/**
 * Records the demo on the hosted site, as a guest: one silent video, three screenshots and a list of the run's
 * transactions, all from the same wallet, so that the evidence page can show one run from end to end.
 *
 *   npm run build
 *   node scripts/record-demo.mjs [output directory]
 *
 * A browser is driven through the page as a visitor would use it: set up a wallet, give the sample agent an
 * allowance, ask it to buy, end the allowance. A pointer and a caption are drawn over the page for the recording;
 * they are not part of the site. Where the page only waits for the network, the video plays four times faster.
 *
 * A purchase the wallet blocks is never sent, so it has no transaction. To have one to point at, each blocked
 * payment is also signed with the sample agent's key and submitted to the ledger by a relayer made for the run,
 * as deployments/testnet/evidence.ts does it: it fails there, for the wallet's own reason, and moves nothing. The
 * caption shows that transaction as it happens.
 *
 * It needs what only the deployment's operator has: the sample agent's key, in the key directory the setup wrote
 * under .local/testnet-demo. It also needs an installed Chrome and ffmpeg on the path. The agent's key signs
 * authorization entries only, so it does not disturb the hosted server, which holds the same key.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const R = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const require = createRequire(`${R}/package.json`);
const { chromium } = require('playwright-core');
// The same copy of the Stellar SDK that the project's SDK loads: XDR values from another copy are not accepted.
const { rpc, xdr, Keypair } = await import(`${R}/node_modules/@stellar/stellar-sdk/lib/esm/index.js`);
const sdk = await import(`${R}/packages/sdk/dist/index.js`);
const node = await import(`${R}/packages/sdk/dist/node.js`);

const out = resolve(process.argv[2] ?? `${R}/.local/demo-video/${new Date().toISOString().replace(/[:.]/g, '-')}`);
const frameDir = `${out}/frames`;
rmSync(frameDir, { recursive: true, force: true });
mkdirSync(frameDir, { recursive: true });
const base = process.env.DEMO_URL ?? 'https://stellar-agent-wallet.fly.dev/';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const short = (hash) => `${hash.slice(0, 8)}…${hash.slice(-6)}`;

// ---- The deployment, and the two keys this script signs with: the sample agent's, and a relayer made now.
const config = await (await fetch(`${base}v1/config`)).json();
const server = new rpc.Server(config.rpc_url, { timeout: 30_000 });
const context = await sdk.networkContext(server, config.passphrase);
const limits = sdk.pipelineLimits({ maxFee: 100_000_000n });
const journal = new sdk.MemoryJournal();
const { key_directory: keys } = JSON.parse(readFileSync(`${R}/.local/testnet-demo/deployment.json`, 'utf8'));
const agent = await node.loadKey(`file:${keys}/agent.key`, process.env);
if (agent.address !== config.agent.signer) throw new Error('The agent key on this machine is not the deployment\'s');
const relayer = sdk.keypairSigner(Keypair.random());
for (let attempt = 1; ; attempt++) {
  try { await server.requestAirdrop(relayer.address); break; } catch (error) { if (attempt >= 6) throw error; await sleep(1500 * attempt); }
}
const units = (amount) => sdk.toContractUnits(amount, config.asset.decimals);
const vendor = (id) => config.vendors.find((candidate) => candidate.id === id).address;
const link = (hash) => `${config.explorer}/tx/${hash}`;

// ---- Recording: frames with their times, played back faster where the page only waits for the network.
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, colorScheme: 'light' });
const frames = [];
let recording = true;
let speed = 1;
const loop = (async () => {
  while (recording) {
    const started = Date.now();
    const image = await page.screenshot({ type: 'jpeg', quality: 88 }).catch(() => null);
    if (image) {
      const name = `f${String(frames.length).padStart(6, '0')}.jpg`;
      writeFileSync(`${frameDir}/${name}`, image);
      frames.push({ name, at: started, speed });
    }
    const left = 90 - (Date.now() - started);
    if (left > 0) await sleep(left);
  }
})();

// A pointer and a caption drawn over the page for the recording only. They sit in the top layer, above dialogs.
await page.addInitScript(() => {
  const make = () => {
    if (document.getElementById('rec-caption')) return;
    const pointer = document.createElement('div');
    pointer.id = 'rec-pointer';
    pointer.setAttribute('popover', 'manual');
    Object.assign(pointer.style, {
      position: 'fixed', inset: 'auto', left: '-40px', top: '-40px', width: '26px', height: '26px', margin: '0', padding: '0',
      borderRadius: '50%', border: '3px solid #0B5D4B', background: 'rgba(11,93,75,.18)', pointerEvents: 'none',
      transition: 'transform 120ms', overflow: 'visible',
    });
    const caption = document.createElement('div');
    caption.id = 'rec-caption';
    caption.setAttribute('popover', 'manual');
    Object.assign(caption.style, {
      // Above the page's own one-line notice, which sits at the bottom centre.
      position: 'fixed', inset: 'auto', left: '50%', bottom: '80px', transform: 'translateX(-50%)', margin: '0',
      maxWidth: '980px', padding: '12px 22px', borderRadius: '12px', border: '0', background: 'rgba(16,18,17,.94)',
      color: '#F3F4F1', font: '600 18px/1.4 "Inter Variable", system-ui, sans-serif', textAlign: 'center',
      boxShadow: '0 10px 30px rgba(0,0,0,.25)', pointerEvents: 'none',
    });
    document.documentElement.append(pointer, caption);
    addEventListener('mousemove', (event) => { pointer.style.left = `${event.clientX - 13}px`; pointer.style.top = `${event.clientY - 13}px`; }, true);
    addEventListener('mousedown', () => { pointer.style.transform = 'scale(.7)'; }, true);
    addEventListener('mouseup', () => { pointer.style.transform = 'scale(1)'; }, true);
    window.__rec = {
      caption(text) {
        caption.textContent = text;
        for (const element of [caption, pointer]) { try { element.hidePopover(); } catch {} }
        if (text) caption.showPopover();
        pointer.showPopover();
      },
      hide(hidden) { for (const element of [caption, pointer]) element.style.visibility = hidden ? 'hidden' : 'visible'; },
    };
    window.__rec.caption('');
  };
  if (document.documentElement) make(); else addEventListener('DOMContentLoaded', make);
  addEventListener('DOMContentLoaded', make);
});
const caption = (text) => page.evaluate((value) => window.__rec?.caption(value), text);
const read = async (ms) => { await sleep(ms); };
/** Run something that only waits for the network; the video plays it back four times faster. */
const waiting = async (work) => { speed = 4; try { return await work(); } finally { speed = 1; } };
const pointAt = async (locator) => {
  await locator.scrollIntoViewIfNeeded();
  await sleep(250);
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y, { steps: 22 });
  await sleep(350);
  return { x, y };
};
const press = async (locator) => { const { x, y } = await pointAt(locator); await page.mouse.click(x, y); };
const settled = (stage) => waiting(async () => {
  await page.locator('body[data-busy="false"]').waitFor({ timeout: 300_000 });
  for (let i = 0; i < 900; i++) {
    if (await page.locator('body').getAttribute('data-last') === stage) return;
    await sleep(200);
  }
  throw new Error(`never reached ${stage}; at ${await page.locator('body').getAttribute('data-last')}`);
});
const scout = () => page.getByTestId('scout');
const openScout = async () => {
  await press(page.locator('[data-tab="agents"]'));
  if (await scout().getAttribute('data-open') !== 'true') await press(scout().locator('.agent-summary'));
};
const task = async (id, stage) => {
  await openScout();
  await press(page.locator(`[data-action="task"][data-task="${id}"]`));
  await settled(stage);
  await page.getByTestId('last-result').scrollIntoViewIfNeeded();
};
const still = async (name) => {
  await page.evaluate(() => window.__rec.hide(true));
  await sleep(150);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  await page.evaluate(() => window.__rec.hide(false));
};
const card = async (title, lines) => {
  const logo = readFileSync(`${R}/docs/brand/sumback-logo.svg`, 'utf8').replace('<svg ', '<svg style="height:64px" ');
  await page.setContent(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@600;700&family=Inter:wght@400;600&display=swap">
    <body style="margin:0;height:100vh;background:#F6F5F1;color:#17181A;display:flex;flex-direction:column;justify-content:center;padding:0 110px;font-family:Inter,system-ui,sans-serif">
    ${logo}<h1 style="font:700 58px/1.08 'Space Grotesk',sans-serif;letter-spacing:-1.5px;margin:44px 0 18px">${title}</h1>
    ${lines.map((line) => `<p style="font-size:24px;line-height:1.45;color:#4A4D52;margin:0 0 6px">${line}</p>`).join('')}</body>`);
  await page.evaluate(() => document.fonts.ready);
  await sleep(700);
};

// ---- Submitting a payment the wallet refuses, as deployments/testnet/evidence.ts does it.
let wallet;
let policy;
const walletRead = () => ({ server, contractId: wallet, source: relayer.address, networkPassphrase: config.passphrase });
const payment = async (amount, recipient) => sdk.transferRequest({
  wallet, policyHash: policy, sequence: (await sdk.readPolicyState(walletRead(), policy)).next_sequence,
  deadline: BigInt((await server.getLatestLedger()).closeTime) + 600n, asset: config.asset.contract, recipient, amount: units(amount),
});
async function signed(request) {
  const operation = sdk.walletOperation(wallet, 'execute', { request });
  const account = await sdk.loadSource(context, relayer.address);
  const recording = await sdk.simulate(context, sdk.buildTransaction(context, account, operation, limits), 'record');
  const [recorded] = recording.result.auth;
  if (!recorded || recording.result.auth.length !== 1) throw new Error('Expected one authorization entry, the agent\'s');
  const window = sdk.authWindow(recording.latestLedger, limits);
  const sign = (entry, of) => sdk.signActionAuthorization({
    entry, request: of, agentAddress: agent.address, networkPassphrase: config.passphrase, ...window, signer: sdk.authSigner(agent),
  });
  const authorized = sdk.withAuth(operation, [await sign(recorded, request)]);
  const needs = await sdk.simulate(context, sdk.buildTransaction(context, account, authorized, limits), 'enforce');
  const instead = async (other) => {
    const call = recorded.rootInvocation.function;
    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanAuthorizationEntry.fromXdr(recorded.toXdr('base64'), 'base64').credentials,
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({
          contractAddress: call.contractFn.contractAddress, functionName: 'execute', args: [sdk.encodeAction(other)],
        })),
        subInvocations: [],
      }),
    });
    return sdk.withAuth(sdk.walletOperation(wallet, 'execute', { request: other }), [await sign(entry, other)]);
  };
  return { operation: authorized, needs, instead };
}
async function refused(operation, needs, expected) {
  const before = await sdk.readWalletBalance(walletRead(), config.asset.contract);
  const tx = sdk.buildTransaction(context, await sdk.loadSource(context, relayer.address), operation, limits);
  const simulated = await sdk.simulate(context, tx, 'enforce').then(() => undefined, (error) => {
    if (!(error instanceof sdk.SimulationRejected)) throw error;
    return error.code;
  });
  if (simulated !== expected) throw new Error(`The simulation answered ${simulated ?? 'that it would pay'}, not ${expected}`);
  const outcome = await sdk.submit(context, await relayer.signTransaction(sdk.assemble(tx, needs, limits), config.passphrase),
    journal, `source:${relayer.address}`, limits);
  if (outcome.status !== 'failed' || outcome.code !== expected) throw new Error(`The transaction was ${outcome.status} ${outcome.code ?? ''}`);
  if (await sdk.readWalletBalance(walletRead(), config.asset.contract) !== before) throw new Error('The balance changed');
  return { transaction: outcome.hash, ledger: outcome.record.ledger ?? null, error: outcome.code };
}

const run = { recorded_at: new Date().toISOString(), service: base.replace(/\/$/, ''), network: config.network, steps: [] };
const step = (entry) => { run.steps.push({ ...entry, ...(entry.transaction ? { link: link(entry.transaction) } : {}) }); };
const lastTx = async () => (await page.getByTestId('last-result').locator('a[href*="/tx/"]').last().getAttribute('href')).split('/tx/')[1];

try {
  await card('Stellar Agent Auth', [
    'ERC-8126 and ERC-8196, adapted to Stellar: an AI agent that is checked, and a wallet that limits what it can spend.',
    'This is Sumback, the example app, on Stellar Testnet. All money here is test money.',
  ]);
  await read(5200);

  await page.goto(base);
  await page.locator('[data-action="connect-guest"]').waitFor({ timeout: 60_000 });
  await caption('Sumback, the example app. You set the rules; the wallet enforces them.');
  await read(3600);

  await caption('Come in as a guest: a test key made in this browser.');
  await press(page.locator('[data-action="connect-guest"]'));
  await page.locator('[data-action="setup"]').waitFor({ timeout: 60_000 });
  await read(1200);
  await caption('The wallet is a smart contract that belongs to you. A faucet puts 100 test dollars in it.');
  await press(page.locator('[data-action="setup"]'));
  await settled('confirmed');
  await page.locator('[data-action="try-sample"], [data-testid="add-agent"]').first().waitFor({ timeout: 60_000 });
  await read(2600);

  const owner = await page.locator('[data-testid="owner"] .addr').getAttribute('title');
  wallet = sdk.deployedAddress(config.passphrase, owner, Uint8Array.from(Buffer.from(config.wallet_salt, 'hex')));
  Object.assign(run, { owner, wallet, agent: { agent_id: config.agent.agent_id, signer: config.agent.signer }, relayer: relayer.address });

  await caption('Give the sample agent an allowance: 5 per purchase, 6 per day, three approved sellers, seven days.');
  if (await page.locator('[data-action="try-sample"]').count() === 0) await press(page.getByTestId('add-agent'));
  await press(page.locator('[data-action="try-sample"]').first());
  await page.locator('dialog[open] form[data-form="allowance"]').waitFor({ timeout: 60_000 });
  await caption('Give the sample agent an allowance: 5 per purchase, 6 per day, three approved sellers, seven days.');
  await read(5200);
  await press(page.locator('dialog[open] form[data-form="allowance"] button[type="submit"]'));
  await settled('confirmed');
  await page.locator('[data-action="task"]:not([disabled])').first().waitFor({ timeout: 120_000 });
  [policy] = await sdk.readActivePolicies(walletRead());
  run.policy_hash = Buffer.from(policy).toString('hex');

  await openScout();
  await caption('The agent is registered and verified, and its allowance is active.');
  await read(2400);
  await still('agent-verified-with-allowance');
  await read(1800);

  await caption('Allowed: the agent buys a brief for 1 tUSD from an approved seller.');
  await task('brief', 'confirmed');
  await read(4200);
  step({ step: 'A purchase inside the allowance', outcome: 'paid', amount: '1', to: 'Ledger Wire', transaction: await lastTx() });

  await caption('Blocked: the dataset costs 8 tUSD, and the limit is 5 per purchase.');
  await task('dataset', 'refused');
  await read(4200);
  await caption('The same payment, signed by the agent and submitted to the ledger anyway…');
  const overLimit = await waiting(async () => {
    const usual = await signed(await payment('1', vendor('ledger-wire')));
    return refused(await usual.instead(await payment('8', vendor('deep-archive'))), usual.needs, 'PaymentLimitExceeded');
  });
  step({ step: 'Over the limit', outcome: 'blocked in the app, and failed on the ledger', amount: '8', to: 'Deep Archive', ...overLimit });
  await caption(`It fails on the ledger: PaymentLimitExceeded. Transaction ${short(overLimit.transaction)}. Nothing moved.`);
  await read(5200);

  await caption('Blocked: the cheapest seller is not one you approved. The agent buys from an approved one instead.');
  await task('cheapest', 'confirmed');
  await read(5200);
  step({ step: 'A purchase inside the allowance, after the unapproved seller was blocked', outcome: 'paid', amount: '1', to: 'Ledger Wire', transaction: await lastTx() });
  await caption('The payment to the unapproved seller, submitted to the ledger anyway…');
  const stranger = await waiting(async () => {
    const usual = await signed(await payment('1', vendor('ledger-wire')));
    return refused(await usual.instead(await payment('0.5', vendor('bargain-data'))), usual.needs, 'RecipientNotAllowed');
  });
  step({ step: 'An unapproved recipient', outcome: 'blocked in the app, and failed on the ledger', amount: '0.5', to: 'Bargain Data', ...stranger });
  await caption(`It fails on the ledger: RecipientNotAllowed. Transaction ${short(stranger.transaction)}. Nothing moved.`);
  await read(5200);

  // A payment the agent signs now, while its allowance still stands, to be submitted after the owner ends it.
  const early = await waiting(async () => signed(await payment('1', vendor('ledger-wire'))));
  await caption('Now the owner ends the allowance. It takes effect at once.');
  await openScout();
  await press(page.locator('[data-action="end"]').first());
  await settled('confirmed');
  await read(2600);
  await caption('Blocked: the allowance has ended.');
  await task('brief', 'refused');
  await read(3800);
  await caption('A payment the agent signed before the allowance ended, submitted now…');
  const late = await waiting(() => refused(early.operation, early.needs, 'Revoked'));
  step({ step: 'After revocation', outcome: 'blocked in the app, and failed on the ledger', amount: '1', to: 'Ledger Wire', ...late });
  await caption(`It fails on the ledger: Revoked. Transaction ${short(late.transaction)}. Nothing moved.`);
  await read(5200);

  await caption('Every step is listed, each with its transaction.');
  await press(page.locator('[data-tab="activity"]'));
  await read(1500);
  await still('activity-paid-and-refused');
  await page.mouse.wheel(0, 520);
  await read(2200);
  await page.mouse.wheel(0, 520);
  await read(2200);
  run.activity = await page.getByTestId('activity').evaluateAll((items) => items.map((item) => ({
    title: item.querySelector('strong')?.textContent ?? '', transactions: [...item.querySelectorAll('a[href*="/tx/"]')].map((a) => a.href.split('/tx/')[1]),
  })));
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'smooth' }));
  await read(900);

  await caption('The wallet’s own record, rebuilt from the ledger and checked against the wallet.');
  await press(page.locator('[data-tab="record"]'));
  await waiting(async () => {
    for (let i = 0; i < 150; i++) {
      if ((await page.getByTestId('history-status').innerText().catch(() => '')) === 'Verified against the wallet') return;
      await sleep(400);
    }
    throw new Error('The record did not verify in time');
  });
  await read(2400);
  await still('record-verified');
  await read(3200);

  await card('Try it yourself', [
    '<b style="color:#0B5D4B;font-family:ui-monospace,Menlo,monospace">stellar-agent-wallet.fly.dev</b>',
    'Code, contract IDs and every transaction in this video: github.com/CenekSanzak/stellar-agent-auth',
  ]);
  await read(5000);

  const history = await sdk.readIndexedHistory(walletRead(), `${base}indexer/`);
  run.record = { status: history.status, entries: history.entries.map(({ entry, transaction, ledger }) => ({ kind: entry.outcome.kind, transaction, ledger, link: link(transaction) })) };
  run.wallet_balance = sdk.fromContractUnits(await sdk.readWalletBalance(walletRead(), config.asset.contract), config.asset.decimals);
} finally {
  recording = false;
  await loop;
  await browser.close();
}

// ---- The video: each frame for as long as it was on screen, waiting played back faster.
const list = frames.map((frame, i) => {
  const next = frames[i + 1]?.at ?? frame.at + 90;
  return `file '${frameDir}/${frame.name}'\nduration ${(Math.max(next - frame.at, 20) / 1000 / frame.speed).toFixed(4)}`;
}).join('\n');
writeFileSync(`${out}/frames.txt`, `${list}\nfile '${frameDir}/${frames.at(-1).name}'\n`);
const made = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${out}/frames.txt`,
  '-vf', 'fps=25,scale=1920:1080:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23',
  '-movflags', '+faststart', `${out}/sumback-demo.mp4`], { stdio: 'inherit' });
if (made.status !== 0) throw new Error('ffmpeg failed');
writeFileSync(`${out}/demo-run.json`, `${JSON.stringify(run, (_, value) => (typeof value === 'bigint' ? value.toString() : value), 2)}\n`);
console.log('frames', frames.length, 'files', readdirSync(out).filter((name) => !name.startsWith('frames')).join(' '));
console.log(JSON.stringify(run.steps, null, 1));
