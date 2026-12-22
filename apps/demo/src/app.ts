import { toContractUnits, type Signer } from '@stellar-agent-auth/sdk';
import { demoServer, indexerUrl, readAttempts, type Config } from './backend.js';
import { StorageJournal, createChain, type AllowanceDraft, type Chain, type OwnerOutcome } from './chain.js';
import { fromHex, toHex } from './format.js';
import type { Stage } from './model.js';
import { ConnectCancelled, connectFreighter, connectGuest, connectWithKit, reconnect, type Owner, type OwnerKind } from './owner.js';
import { agentName, initialState, initialUi, phaseOf, taskAllowance, type Activity, type Dialog, type State, type Tab } from './state.js';
import { renderAgents, renderDialog, setupPrompt } from './views/agents.js';
import { renderSellers } from './views/market.js';
import { renderRecord } from './views/record.js';
import { renderWallet } from './views/wallet.js';
import {
  renderAccount, renderChecking, renderFooter, renderHint, renderNetwork, renderNotice, renderSetup, renderTabs, renderToast,
  renderTour, renderWelcome,
} from './views/welcome.js';
import { renderActivity } from './views/work.js';
import { stageVerdict } from './model.js';

/**
 * The page: one state object, a few actions that change it, and sections that are redrawn when their HTML changes.
 *
 * Two rules keep it honest. An owner action is shown at the stage it has really reached, so "submitted" is never
 * shown as done. And everything about the wallet is read back from the network after each action, not assumed from
 * the action's result.
 */

const REFRESH_MS = 5_000;
/** The agent's identity and verification change rarely; they are read on every sixth refresh. */
const AGENT_EVERY = 6;
const KEEP_ACTIVITY = 30;
/** How long the record may trail the wallet before the page calls it incomplete. */
const CATCH_UP_MS = 45_000;
const LAST_KEY = 'scout-demo:last';

export function startApp(root: Document, storage: Storage = localStorage) {
  const state: State = initialState();
  let chain: Chain | undefined;
  let signer: Signer | undefined;
  let disconnectWallet: (() => Promise<void>) | undefined;
  let nextId = 1;
  let refreshing = false;
  let refreshAgain = false;
  let refreshes = 0;
  let behindSince: number | null = null;
  const drawn = new Map<string, string>();
  let dialogOpener: HTMLElement | null = null;
  let dialogWasOpen = false;

  const sections: Record<string, (current: State) => string> = {
    network: renderNetwork, account: renderAccount, notice: renderNotice, welcome: renderWelcome, checking: renderChecking,
    setup: renderSetup, wallet: renderWallet, tour: renderTour, tabs: renderTabs, hint: renderHint, agents: renderAgents,
    activity: renderActivity, record: renderRecord, sellers: renderSellers, toast: renderToast, footer: renderFooter,
  };

  function render() {
    for (const [id, draw] of Object.entries(sections)) {
      const html = draw(state);
      if (drawn.get(id) === html) continue;
      drawn.set(id, html);
      root.getElementById(id)!.innerHTML = html;
    }
    // The window over the page is drawn when it changes and left alone otherwise, so that a refresh never clears
    // what the owner is typing in it.
    const host = root.getElementById('dialog') as HTMLDialogElement;
    const [key, html] = renderDialog(state, root.location.origin);
    if (drawn.get('dialog') !== key) {
      drawn.set('dialog', key);
      host.innerHTML = html;
      if (key && !host.open) {
        dialogOpener = root.activeElement instanceof HTMLElement ? root.activeElement : null;
        host.showModal();
        host.querySelector<HTMLElement>('button, input, textarea, [href]')?.focus();
      }
      if (!key && host.open) host.close();
    }
    if (dialogWasOpen && !state.ui.dialog) {
      dialogOpener?.focus();
      dialogOpener = null;
    }
    dialogWasOpen = Boolean(state.ui.dialog);
    root.body.dataset['busy'] = state.busy ? 'true' : 'false';
    root.body.dataset['phase'] = phaseOf(state);
    // How far the newest action has got, whichever section is in view.
    root.body.dataset['last'] = state.activity[0]?.stage ?? '';
  }

  // ---- What was done, kept in this browser per wallet ----

  const activityKey = () => (state.session ? `scout-demo:activity:${state.session.wallet}` : undefined);
  const tourKey = () => (state.session ? `scout-demo:tour:${state.session.wallet}` : undefined);

  function saveActivity() {
    const key = activityKey();
    if (!key) return;
    try {
      storage.setItem(key, JSON.stringify(state.activity));
    } catch {
      // A full or unavailable store loses the list on reload and nothing else.
    }
  }

  function loadTour() {
    const key = tourKey();
    if (!key) return;
    try {
      state.ui.tourDismissed = storage.getItem(key) === '1';
    } catch {
      // Not remembered, then.
    }
  }

  function loadActivity() {
    const key = activityKey();
    if (!key) return;
    try {
      const stored: unknown = JSON.parse(storage.getItem(key) ?? '[]');
      if (!Array.isArray(stored)) return;
      const earlier = (stored as Activity[]).filter((item) => typeof item?.id === 'number' && typeof item.title === 'string')
        // Whatever was in flight when the page closed is no longer being watched from here.
        .map((item) => (item.stage === 'preparing' || item.stage === 'signing' ? { ...item, stage: 'error' as Stage, detail: 'The page was closed before this was sent.' } : item));
      const known = new Set(state.activity.map((item) => item.id));
      state.activity = [...state.activity, ...earlier.filter((item) => !known.has(item.id))].slice(0, KEEP_ACTIVITY);
      nextId = Math.max(nextId, ...state.activity.map((item) => item.id + 1));
    } catch {
      // Unreadable history is no history.
    }
  }

  function track(kind: Activity['kind'], title: string): Activity {
    const item: Activity = { id: nextId++, at: new Date().toISOString(), kind, title, stage: 'preparing', detail: '', hash: null };
    state.activity = [item, ...state.activity].slice(0, KEEP_ACTIVITY);
    return item;
  }

  const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

  /** Run one action at a time, showing what is in progress, and read everything back afterwards. */
  async function exclusive(label: string, work: () => Promise<void>) {
    if (state.busy) return;
    state.busy = label;
    render();
    try {
      await work();
    } finally {
      saveActivity();
      // Read everything back before saying it is done, so that the page never says "confirmed" beside what was
      // true before: an allowance that is approved and not yet shown, or a balance that has not moved.
      await refresh();
      state.busy = null;
      flash();
      render();
    }
  }

  /** Say what the action that just ended came to, for a few seconds. The whole of it is under Activity. */
  let flashTimer: ReturnType<typeof setTimeout> | undefined;
  function flash() {
    const item = state.activity[0];
    if (!item) return;
    const steps = item.result?.steps ?? [];
    const paid = steps.filter((step) => step.status === 'paid').length;
    const verdict = stageVerdict(item.stage);
    state.ui.flash = item.result
      ? { text: `${item.title}: ${paid} of ${steps.length} bought`, tone: paid === steps.length ? 'good' : paid ? 'warn' : 'muted' }
      : { text: `${item.title}: ${verdict.label.toLowerCase()}${item.detail && item.stage !== 'confirmed' ? `. ${item.detail}` : ''}`, tone: verdict.tone };
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { state.ui.flash = null; render(); }, 7_000);
  }

  /** One owner transaction inside an action that is already running, with its stages shown as they are reached. */
  async function ownerStep(title: string, run: (onStage: (stage: Stage, hash?: string) => void) => Promise<OwnerOutcome>) {
    const item = track('owner', title);
    const outcome = await run((stage, hash) => {
      item.stage = stage;
      if (hash) item.hash = hash;
      render();
    });
    item.stage = outcome.stage;
    item.detail = outcome.stage === 'confirmed' ? '' : outcome.detail;
    item.hash = outcome.hash ?? item.hash;
    return outcome;
  }

  const ownerAction = (title: string, run: Parameters<typeof ownerStep>[1]) =>
    exclusive(title, async () => { await ownerStep(title, run); });

  async function refresh() {
    if (!chain || !state.config) return;
    if (refreshing) {
      // Something changed while a read was under way; read once more when it finishes.
      refreshAgain = true;
      return;
    }
    refreshing = true;
    try {
      // Reads that do not depend on each other go out together, and the page is drawn as each group comes back:
      // on a public network a read takes a good part of a second, and a visitor should not wait for all of them.
      const { owner, config } = state;
      if (!owner) {
        state.now = await chain.ledgerTime();
      } else {
        const { address } = owner;
        const stale = !state.agent || refreshes % AGENT_EVERY === 0;
        refreshes += 1;
        const active = chain;
        // First, who this is: does the account exist, and is there a wallet. Everything shown depends on that.
        const [now, funded, session] = await Promise.all([
          active.ledgerTime(),
          state.accountFunded ? true : active.accountExists(address),
          // The server derives the wallet address and says whether the wallet exists yet.
          state.session?.deployed ? state.session : demoServer.session(address),
        ]);
        if (state.owner?.address !== address) return;
        const found = !state.session?.deployed && session.deployed;
        Object.assign(state, { now, accountFunded: funded, session });
        if (found) {
          loadActivity();
          loadTour();
        }
        render();
        if (session.deployed) {
          const indexer = indexerUrl(config);
          const scout = stale ? active.readAgentView().then((view) => { state.agent = view; render(); }) : undefined;
          const wallet = active.readWalletView(session.wallet).then((view) => { state.wallet = view; render(); });
          const record = Promise.all([active.history(session.wallet, indexer), readAttempts(indexer, session.wallet)]).then(([history, attempts]) => {
            Object.assign(state, { history, attempts, historyError: null });
            // Behind by its newest entries, and not for long: the indexer has not read them yet.
            const behind = history.status === 'incomplete' && /not yet visible|No events found/.test(history.detail);
            behindSince = behind ? behindSince ?? Date.now() : null;
            state.catchingUp = behindSince !== null && Date.now() - behindSince < CATCH_UP_MS;
          }, (error: unknown) => { state.historyError = message(error); });
          // Agents the owner brought: who they are comes from the server, what they are from the registries.
          const own = demoServer.agents(address).catch(() => state.own).then((linked) => Promise.all(linked.map(async (agent) => {
            const before = state.own.find((item) => item.agent_id === agent.agent_id);
            const view = before?.view && !stale ? before.view : await active.readAgentView(agent.agent_id).catch(() => before?.view ?? null);
            return { ...agent, view };
          }))).then((agents) => {
            // An agent that arrives while the owner is waiting for it is what they were waiting for: go on to
            // its allowance.
            const fresh = state.agentsRead ? agents.find((agent) => !state.own.some((before) => before.agent_id === agent.agent_id)) : undefined;
            state.own = agents;
            if (fresh && state.ui.dialog?.kind === 'connect') {
              Object.assign(state.ui, { dialog: { kind: 'allowance', agent: fresh.agent_id }, openAgent: fresh.agent_id, tab: 'agents' });
            }
          });
          // The allowances need the record first: ended ones are no longer listed by the wallet, and the record
          // names every one it ever had.
          const policies = record.then(async () => {
            const known = (state.history?.entries ?? []).flatMap(({ entry }) =>
              (entry.outcome.kind === 'PolicyCreated' ? [toHex(entry.outcome.policy_hash)] : []));
            state.policies = await active.readPolicies(session.wallet, [...known, ...state.policies.map((policy) => policy.hash)]);
            state.exposure = active.exposure(state.policies, state.now);
          });
          await Promise.all([scout, wallet, record, own, policies]);
          state.agentsRead = true;
        }
      }
      state.readError = null;
    } catch (error) {
      state.readError = message(error);
    } finally {
      refreshing = false;
      render();
    }
    if (refreshAgain) {
      refreshAgain = false;
      await refresh();
    }
  }

  function reset() {
    signer = undefined;
    disconnectWallet = undefined;
    Object.assign(state, {
      owner: null, session: null, accountFunded: null, wallet: null, policies: [], agentsRead: false, exposure: [], history: null,
      historyError: null, catchingUp: false, attempts: [], activity: [], agent: null, own: [], connectError: null,
      reconnecting: false,
    });
    state.ui = { ...initialUi(), dialog: state.ui.dialog?.kind === 'allowance' ? state.ui.dialog : null };
  }

  async function connect(make: (config: Config) => Promise<Owner> | Owner, quiet = false) {
    if (!state.config || state.busy) return;
    state.connectError = null;
    try {
      const owner = await make(state.config);
      reset();
      signer = owner.signer;
      disconnectWallet = owner.disconnect;
      state.owner = { kind: owner.kind, label: owner.label, address: owner.address };
      // Remembered, so that a reload comes back as the same owner without asking them again.
      try {
        storage.setItem(LAST_KEY, owner.kind);
      } catch {
        // Not remembered, then.
      }
    } catch (error) {
      // Coming back after a reload fails quietly: the welcome page is the answer, not an error about a wallet.
      if (!(error instanceof ConnectCancelled) && !quiet) state.connectError = message(error);
    }
    state.reconnecting = false;
    render();
    await refresh();
  }

  /** Friendbot, the wallet, and the first test dollars, one after the other. It stops at the first step that fails. */
  const setup = () => exclusive('Setting up your wallet', async () => {
    const { address } = state.owner!;
    if (!(await chain!.accountExists(address))) {
      state.busy = 'Asking Friendbot for test XLM';
      render();
      const item = track('owner', 'Get test XLM for fees');
      try {
        await chain!.requestTestXlm(address);
        item.stage = 'confirmed';
      } catch (error) {
        item.stage = 'error';
        item.detail = `Friendbot did not answer: ${message(error)}. Try again in a moment.`;
        return;
      }
    }
    state.accountFunded = true;
    state.busy = 'Creating your wallet';
    render();
    state.session = await demoServer.session(address);
    if (!state.session.deployed) {
      const created = await ownerStep('Create your wallet', (onStage) => chain!.createWallet(signer!, onStage));
      if (created.stage !== 'confirmed') return;
      state.session = await demoServer.session(address);
      if (!state.session.deployed) return;
    }
    state.busy = 'Adding test dollars';
    render();
    await faucet();
  });

  async function faucet() {
    const { asset, faucet_amount: amount } = state.config!;
    const item = track('faucet', `Add ${amount} ${asset.code}`);
    try {
      const funded = await demoServer.fund(state.owner!.address);
      item.stage = funded.status === 'success' ? 'confirmed' : 'unsettled';
      item.hash = funded.tx_hash;
      item.detail = funded.status === 'success' ? 'Sent by the demo\'s faucet, not by you.' : `The transaction is ${funded.status}.`;
    } catch (error) {
      item.stage = 'error';
      item.detail = message(error);
    }
  }

  const number = (form: FormData, name: string) => Number(form.get(name));
  const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
  const walletId = () => state.session!.wallet;

  const actions: Record<string, (target: HTMLElement) => Promise<void>> = {
    'connect-guest': () => connect((config) => connectGuest(config.passphrase, storage)),
    'connect-freighter': () => connect((config) => connectFreighter(config.passphrase)),
    'connect-kit': () => connect((config) => connectWithKit(config.passphrase)),
    disconnect: async () => {
      await disconnectWallet?.();
      try {
        storage.removeItem(LAST_KEY);
      } catch {
        // Nothing to forget.
      }
      reset();
      render();
    },
    setup,
    fund: () => exclusive('The faucet is adding test dollars', faucet),
    freeze: () => ownerAction('Freeze all agents', (onStage) => chain!.ownerCall(signer!, walletId(), 'pause', {}, onStage)),
    unfreeze: () => ownerAction('Unfreeze the wallet', (onStage) => chain!.ownerCall(signer!, walletId(), 'resume', {}, onStage)),
    end: (target) => ownerAction('End an allowance', (onStage) =>
      chain!.ownerCall(signer!, walletId(), 'revoke_policy', { policy_hash: fromHex(target.dataset['policy']!) }, onStage)),
    task: (target) => {
      const task = state.config!.tasks.find(({ id }) => id === target.dataset['task']);
      const allowance = taskAllowance(state);
      if (!task || !allowance) return Promise.resolve();
      return exclusive(`Scout is working: ${task.label}`, async () => {
        const item = track('task', task.label);
        item.policy = allowance.hash;
        try {
          const result = await demoServer.task(state.owner!.address, task.id, allowance.hash);
          item.result = result;
          const paid = result.steps.some((step) => step.status === 'paid');
          const open = result.steps.some((step) => step.status === 'unsettled');
          item.stage = open ? 'unsettled' : paid ? 'confirmed' : 'refused';
        } catch (error) {
          item.stage = 'error';
          item.detail = message(error);
        }
      });
    },
    'set-allowance': async (target) => {
      const agent = target.dataset['agent'];
      state.ui.dialog = agent ? { kind: 'allowance', agent } : null;
      render();
    },
    'try-sample': async () => {
      const agent = state.config!.agent.agent_id;
      Object.assign(state.ui, { sample: true, openAgent: agent, dialog: { kind: 'allowance', agent } });
      render();
    },
    dialog: async (target) => {
      state.ui.dialog = { kind: target.dataset['dialog'] } as Dialog;
      render();
    },
    'close-dialog': async () => {
      state.ui.dialog = null;
      render();
    },
    tab: async (target) => {
      state.ui.tab = target.dataset['tab'] as Tab;
      render();
    },
    goto: async (target) => {
      state.ui.tab = target.dataset['goto'] as Tab;
      render();
    },
    'toggle-agent': async (target) => {
      const agent = target.dataset['agent']!;
      // Folding the only agent's row is allowed too: an empty string is nobody's ID.
      state.ui.openAgent = target.getAttribute('aria-expanded') === 'true' ? '' : agent;
      render();
    },
    'toggle-details': async () => {
      state.ui.details = !state.ui.details;
      render();
    },
    'dismiss-tour': async () => {
      state.ui.tourDismissed = true;
      const key = tourKey();
      if (key) {
        try {
          storage.setItem(key, '1');
        } catch {
          // Hidden for this visit only.
        }
      }
      render();
    },
    copy: async (target) => {
      const value = target.dataset['copy'];
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
      } catch {
        // The short form stays on the page; the full value is still in the title.
      }
      state.ui.copiedValue = value;
      state.ui.flash = { text: 'Copied', tone: 'good' };
      render();
      setTimeout(() => { state.ui.copiedValue = null; if (state.ui.flash?.text === 'Copied') state.ui.flash = null; render(); }, 2_000);
    },
    'copy-prompt': async () => {
      const prompt = setupPrompt(state.config!, state.owner!.address, root.location.origin);
      try {
        await navigator.clipboard.writeText(prompt);
      } catch {
        // No clipboard here: select the text, so one keystroke copies it.
        root.querySelector<HTMLTextAreaElement>('textarea.prompt')?.select();
      }
      state.ui.copied = true;
      render();
      setTimeout(() => { state.ui.copied = false; render(); }, 2_000);
    },
    'toggle-table': async (target) => {
      const id = Number(target.dataset['id']);
      state.ui.tables = state.ui.tables.includes(id) ? state.ui.tables.filter((open) => open !== id) : [...state.ui.tables, id];
      render();
    },
  };
  /** Things that only change what is shown; they are allowed while something else is running. */
  const passive = new Set(['toggle-table', 'toggle-details', 'toggle-agent', 'tab', 'goto', 'dialog', 'close-dialog', 'set-allowance', 'try-sample', 'copy-prompt', 'copy', 'dismiss-tour']);

  const forms: Record<string, (form: FormData) => Promise<void>> = {
    allowance: (form) => {
      const agentId = text(form, 'agent') || state.config!.agent.agent_id;
      return ownerAction(`Approve ${agentName(state, agentId)}'s allowance`, async (onStage) => {
        // The wallet will ask for every check the agent has passed today, and no check it never had.
        const view = agentId === state.config!.agent.agent_id ? state.agent : state.own.find((agent) => agent.agent_id === agentId)?.view;
        const passed = new Set((view?.result?.checks ?? []).filter((check) => check.outcome === 'Passed').map((check) => check.kind));
        const draft: AllowanceDraft = {
          perPurchase: text(form, 'perPurchase'), perDay: text(form, 'perDay'), total: text(form, 'total'),
          days: number(form, 'days'), vendors: form.getAll('vendor').map(String),
          maxRisk: number(form, 'maxRisk'), maxAgeDays: number(form, 'maxAgeDays'), agentId,
          requiredChecks: (['Endpoint', 'Metadata', 'SignerAccount'] as const).filter((kind) => passed.has(kind)),
        };
        try {
          const policy = await chain!.draftAllowance(draft);
          return await chain!.ownerCall(signer!, walletId(), 'approve_policy', { policy }, onStage);
        } catch (error) {
          // A value the form let through and the SDK did not: nothing was signed.
          return { stage: 'error', hash: null, detail: message(error) };
        }
      });
    },
    withdraw: (form) => ownerAction('Withdraw', async (onStage) => {
      try {
        const amount = toContractUnits(text(form, 'amount'), state.config!.asset.decimals);
        return await chain!.ownerCall(signer!, walletId(), 'withdraw',
          { asset: state.config!.asset.contract, recipient: text(form, 'recipient'), amount }, onStage);
      } catch (error) {
        return { stage: 'error', hash: null, detail: message(error) };
      }
    }),
  };

  const TABS = ['agents', 'activity', 'record', 'sellers'] as const;
  root.addEventListener('keydown', (event) => {
    const tab = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = TABS.indexOf(tab.dataset['tab'] as typeof TABS[number]);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? TABS.length - 1
        : event.key === 'ArrowRight' ? (index + 1) % TABS.length
          : (index + TABS.length - 1) % TABS.length;
    state.ui.tab = TABS[next]!;
    render();
    root.getElementById(`tab-${TABS[next]}`)?.focus();
  });
  root.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    const name = target?.dataset['action'] ?? '';
    const action = actions[name];
    if (target && action && (!state.busy || passive.has(name))) void action(target);
  });
  // Escape, or a click beside the window, closes it; the state has to hear of it.
  const host = root.getElementById('dialog') as HTMLDialogElement;
  host.addEventListener('close', () => {
    if (state.ui.dialog) {
      state.ui.dialog = null;
      render();
    }
  });
  host.addEventListener('click', (event) => { if (event.target === host) host.close(); });
  root.addEventListener('submit', (event) => {
    const form = (event.target as HTMLElement).closest<HTMLFormElement>('form[data-form]');
    const handler = form && forms[form.dataset['form'] ?? ''];
    if (!form || !handler) return;
    event.preventDefault();
    if (state.busy) return;
    // What was filled in is read before the window that holds it is closed.
    const filled = new FormData(form);
    const agent = filled.get('agent');
    Object.assign(state.ui, { dialog: null, tab: 'agents', ...(typeof agent === 'string' && agent ? { openAgent: agent } : {}) });
    render();
    void handler(filled);
  });

  async function boot() {
    // A link from an agent's set-up names the agent that is waiting for an allowance.
    const asked = new URLSearchParams(root.location.search).get('agent');
    if (asked && /^\d{1,19}$/.test(asked)) Object.assign(state.ui, { dialog: { kind: 'allowance', agent: asked }, openAgent: asked });
    render();
    try {
      state.config = await demoServer.config();
      chain = createChain(state.config, new StorageJournal(storage, `scout-demo:journal:${state.config.passphrase}`));
    } catch (error) {
      state.fatal = `The demo server could not be reached: ${message(error)}. Reload in a moment.`;
    }
    render();
    let last: string | null = null;
    try {
      last = storage.getItem(LAST_KEY);
    } catch {
      // Storage is unavailable: start at the welcome page.
    }
    if (state.config && (last === 'guest' || last === 'freighter' || last === 'kit')) {
      // Whoever was here before the reload: found again without a click, or not at all.
      state.reconnecting = true;
      render();
      await connect((config) => reconnect(last as OwnerKind, config.passphrase, storage), true);
    } else {
      await refresh();
    }
    // Nothing is read for a page nobody is looking at.
    setInterval(() => { if (!state.busy && !root.hidden) void refresh(); }, REFRESH_MS);
    root.addEventListener('visibilitychange', () => { if (!root.hidden && !state.busy) void refresh(); });
  }

  return { boot, state };
}
