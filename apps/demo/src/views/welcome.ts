import { addrCopy, esc, icon } from '../format.js';
import { currentAllowance, listedAgents, phaseOf, tourVisible, type State, type Tab } from '../state.js';

/** Which network this is, said plainly, so nobody mistakes test money for money. */
export function renderNetwork(state: State): string {
  if (!state.config) return '';
  return state.config.network === 'testnet'
    ? '<span class="pill" title="Stellar Testnet. Nothing here has any value.">Testnet · test money only</span>'
    : '<span class="pill">Local network · test money only</span>';
}

/** Who is connected, and how. */
export function renderAccount(state: State): string {
  const { config, owner } = state;
  if (!config || !owner) return '';
  const guest = owner.kind === 'guest'
    ? '<span class="small guest-note">Guest key stays in this browser</span>'
    : '';
  return `<span class="account" data-testid="owner" data-kind="${esc(owner.kind)}">
      <span class="account-kind">${esc(owner.label)}</span>${addrCopy(owner.address, config.explorer, state.ui.copiedValue, 'your account')}
      ${guest}</span>
    <button class="ghost" data-action="dialog" data-dialog="help">How this works</button>
    <button class="ghost" data-action="disconnect">Disconnect</button>`;
}

/** Problems that stop the page, and reads that failed. */
export function renderNotice(state: State): string {
  if (state.fatal) return `<p class="banner bad" data-testid="fatal">${esc(state.fatal)}</p>`;
  if (!state.config) return '<p class="muted center" data-testid="loading">Loading…</p>';
  if (state.readError) {
    return `<p class="banner warn" data-testid="read-error">Some of what is shown may be out of date: ${esc(state.readError)}</p>`;
  }
  return '';
}

/** What this is, for someone who has just arrived, and the ways in. */
export function renderWelcome(state: State): string {
  if (phaseOf(state) !== 'welcome') return '';
  return `<div class="hero">
    <p class="hero-name">Sumback, a wallet for your AI agent</p>
    <h1>Give your AI agent an allowance, not your keys.</h1>
    <p class="lede">You keep the wallet. An agent can pay from it only inside limits you set: how much, which sellers,
      and until when. You can freeze every agent, or end one allowance, at any time.</p>
    <div class="actions">
      <button class="primary big" data-action="connect-guest">Try it as a guest</button>
      <button class="big" data-action="connect-freighter">Connect Freighter</button>
      <button class="big" data-action="connect-kit">Other wallets</button>
    </div>
    <p class="small">Guest mode makes a throwaway test-network key in this browser. The key stays here. If you clear
      this browser's site data, this wallet cannot be opened again. There is nothing to install and nothing real at stake.</p>
    <p class="small"><button class="quiet" data-action="dialog" data-dialog="help">How this works</button></p>
    ${state.connectError ? `<p class="banner bad" data-testid="connect-error">${esc(state.connectError)}</p>` : ''}
  </div>
  <ol class="how">
    <li><span class="how-n">1</span><div><h3>Set up a wallet</h3>
      <p>One button funds a test account, creates a wallet only you control, and adds test dollars.</p></div></li>
    <li><span class="how-n">2</span><div><h3>Connect an agent and give it an allowance</h3>
      <p>Your own AI agent is the point. Scout, a sample agent, is there if you want to see a purchase first.</p></div></li>
    <li><span class="how-n">3</span><div><h3>Watch the wallet pay or refuse</h3>
      <p>The agent asks to buy. The wallet checks the allowance, pays or refuses, and keeps a record you can read.</p></div></li>
  </ol>`;
}

/**
 * The moment between being connected and knowing what the owner has. Nothing is offered in it: someone who set
 * their wallet up yesterday must not be shown the steps of setting it up.
 */
export function renderChecking(state: State): string {
  if (phaseOf(state) !== 'checking') return '';
  return `<p class="muted center" data-testid="checking">${state.reconnecting ? 'Reconnecting…' : 'Looking for your wallet…'}</p>`;
}

/** The way from a connected account to a funded wallet. One button does it; each step says where it stands. */
export function renderSetup(state: State): string {
  const { config, owner, session } = state;
  if (phaseOf(state) !== 'setup' || !config || !owner) return '';
  const step = (done: boolean, title: string, text: string) =>
    `<li class="${done ? 'done' : ''}"><span class="check" aria-hidden="true">${done ? icon('check') : ''}</span><div><strong>${esc(title)}</strong><p>${text}</p></div></li>`;
  const guest = owner.kind === 'guest';
  return `<div class="card setup" data-testid="setup">
    <h2>Set up your wallet</h2>
    <p>This creates a wallet only you control. After it is ready, you connect an agent and give it an allowance.
      Until then nothing can spend from it.</p>
    ${guest ? `<p class="banner warn" data-testid="guest-warning">You are a guest. The key for this wallet lives in this browser.
      If you clear this browser's site data, you cannot open this wallet again.</p>` : ''}
    <ol class="checklist">
      ${step(state.accountFunded === true, 'Test XLM for network fees',
    `Your account ${addrCopy(owner.address, null, state.ui.copiedValue, 'your account')} needs a little test XLM so it can send its own transactions. Friendbot gives that test XLM for free.`)}
      ${step(false, 'Create the wallet',
    guest ? 'The page deploys a wallet contract with you as its owner. A guest signs that in this browser.'
      : 'A contract is deployed with you as its owner. Your wallet asks you to approve it.')}
      ${step(false, `Add ${esc(config.faucet_amount)} ${esc(config.asset.code)}`,
    `The faucet sends test dollars to the wallet${session ? `, at ${addrCopy(session.wallet, null, state.ui.copiedValue, 'the wallet')}` : ''}. Those dollars have no value.`)}
    </ol>
    <button class="primary big" data-action="setup">Set up my wallet</button>
    <p class="small"><button class="quiet" data-action="dialog" data-dialog="help">How this works</button></p>
    ${state.busy ? `<p class="working" data-testid="busy">${esc(state.busy)}…</p>` : ''}
  </div>`;
}

const TABS: [Tab, string][] = [['agents', 'Agents'], ['activity', 'Activity'], ['record', 'Record'], ['sellers', 'Sellers']];

const TAB_HINT: Record<Tab, string> = {
  agents: 'Connect an agent, give it an allowance, and ask it to buy. Each agent spends only inside its own allowance.',
  activity: 'What you and your agents just did in this browser, newest first. The wallet\'s own record is under Record.',
  record: 'Payments and changes the wallet wrote on the ledger, checked here against the wallet itself. Refusals are listed separately.',
  sellers: 'Sample shops agents can buy from. An allowance names which of them an agent may pay.',
};

/** The four things there are to look at. One at a time: the page is the wallet and one of these. */
export function renderTabs(state: State): string {
  if (phaseOf(state) !== 'ready') return '';
  const count = (tab: Tab) => (tab === 'activity' && state.activity.length ? `<span class="count">${state.activity.length}</span>` : '');
  return `<div class="tabs" role="tablist" aria-label="Sections">${TABS.map(([tab, label]) => {
    const selected = state.ui.tab === tab;
    return `<button role="tab" class="tab" id="tab-${tab}" aria-controls="${tab}" tabindex="${selected ? '0' : '-1'}" aria-selected="${selected}" data-action="tab" data-tab="${tab}">${label}${count(tab)}</button>`;
  }).join('')}</div>`;
}

/** What the open section is for, in one sentence. */
export function renderHint(state: State): string {
  if (phaseOf(state) !== 'ready') return '';
  return `<p class="tab-hint" data-testid="tab-hint">${esc(TAB_HINT[state.ui.tab])}</p>`;
}

/**
 * The first-run guide. It follows the same order as the page: connect an agent, give an allowance, ask it to buy,
 * then read what happened.
 */
export function renderTour(state: State): string {
  if (!tourVisible(state) || !state.config) return '';
  const listed = listedAgents(state);
  const allowed = listed.some((agent) => currentAllowance(state, agent.id));
  const bought = state.activity.some((item) => item.kind === 'task')
    || (state.history?.entries ?? []).some((record) => record.entry.outcome.kind === 'AccountPayment');
  const funded = (state.wallet?.balance ?? 0n) > 0n;
  const steps = [
    { done: true, title: 'Your wallet is ready', text: funded
      ? 'It holds test dollars. Only you can take money out.'
      : 'The wallet is empty. Add test dollars before an agent can spend.' },
    { done: listed.length > 0, title: 'Connect your agent', text: 'Paste one sentence into your own AI agent. Scout is there if you want a sample first.' },
    { done: allowed, title: 'Give it an allowance', text: 'Say how much it may spend, which sellers it may pay, and until when.' },
    { done: bought, title: 'Ask it to buy', text: listed.some((agent) => !agent.sample)
      ? 'Ask your agent in the terminal. Scout has tasks in its row.'
      : 'Open the agent and give it a task, or ask your own agent from the terminal.' },
    { done: bought, title: 'See what happened', text: 'Activity shows what was asked. Record shows what the wallet paid or refused.' },
  ];
  const current = steps.findIndex((step) => !step.done);
  const action = current === 1
    ? `${state.config.own_agents.setup ? '<button class="primary" data-action="dialog" data-dialog="connect">Connect your agent</button>' : ''}
        <button data-action="try-sample">See it with a sample agent</button>`
    : current === 2 && listed[0]
      ? `<button class="primary" data-action="set-allowance" data-agent="${esc(listed[0].id)}">Set an allowance</button>`
      : current === 3
        ? '<button class="primary" data-action="goto" data-goto="agents">Open Agents</button>'
        : current === 4
          ? '<button class="primary" data-action="goto" data-goto="activity">Open Activity</button>'
          : '';
  return `<div class="tour card" data-testid="tour" aria-label="First steps">
    <div class="tour-head">
      <h2>First steps</h2>
      <button class="ghost" data-action="dismiss-tour">Hide these steps</button>
    </div>
    <ol class="tour-steps">${steps.map((step, index) =>
      `<li class="${step.done ? 'done' : index === current ? 'current' : ''}">
        <span class="how-n">${step.done ? icon('check') : String(index + 1)}</span>
        <div><strong>${esc(step.title)}</strong><p>${esc(step.text)}</p></div>
      </li>`).join('')}</ol>
    ${action ? `<div class="actions">${action}</div>` : ''}
  </div>`;
}

/** The explanation that stays available after the welcome page is gone. */
export function helpDialog(state: State): string {
  const guest = state.owner?.kind === 'guest';
  return `<div class="form" data-testid="help-dialog">
    <div class="dialog-head"><h2 id="dialog-title">How this works</h2>
      <button class="ghost icon-only" data-action="close-dialog" aria-label="Close">${icon('close')}</button></div>
    <ol class="steps-list">
      <li><strong>You own the wallet.</strong> It is a smart contract. Agents never receive your keys.</li>
      <li><strong>You connect an agent.</strong> Your own AI agent is the product. Scout is a sample that runs on this site.</li>
      <li><strong>You give that agent an allowance.</strong> How much per purchase, per day and in total, which sellers, and until when.</li>
      <li><strong>The agent asks to buy.</strong> The wallet pays only inside that allowance, and refuses the rest.</li>
      <li><strong>You can stop it.</strong> Freeze all agents stops every agent. End allowance stops one agent. Withdrawals still work while the wallet is frozen.</li>
    </ol>
    ${guest ? '<p class="banner warn small">A guest key lives in this browser. Clearing this browser\'s site data means this wallet cannot be opened again.</p>' : ''}
    <p class="small">Everything here is test money. Nothing has any value.</p>
  </div>`;
}

/** What is going on right now, or what the last action came to. One line, out of the way of the page. */
export function renderToast(state: State): string {
  // During set-up the progress is said in the set-up card itself.
  if (state.busy) return phaseOf(state) === 'ready' ? `<div class="toast" role="status"><span class="working" data-testid="busy">${esc(state.busy)}…</span></div>` : '';
  const { flash } = state.ui;
  return flash ? `<div class="toast ${flash.tone}" role="status" data-testid="flash">${esc(flash.text)}</div>` : '';
}

/** Where to look further. */
export function renderFooter(state: State): string {
  const { config } = state;
  if (!config) return '';
  return `<p>Sumback is a working example of <a href="https://github.com/CenekSanzak/stellar-agent-auth" target="_blank" rel="noreferrer">stellar-agent-auth</a>:
    agent identity, time-limited verification and policy-limited wallets as Soroban contracts, with payments over x402.
    Everything here runs on ${config.network === 'testnet' ? 'Stellar Testnet' : 'a local network'}; the assets have no value.</p>`;
}
