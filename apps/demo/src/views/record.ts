import { addr, addrCopy, copyControl, esc, tx, utc } from '../format.js';
import { describeOutcome, explainRefusal, policySentences, policyStatus, type Tone } from '../model.js';
import { phaseOf, type State } from '../state.js';

const COMPLETENESS: Record<string, { tone: Tone; label: string }> = {
  verified: { tone: 'good', label: 'Verified against the wallet' },
  incomplete: { tone: 'warn', label: 'Incomplete' },
  mismatch: { tone: 'bad', label: 'Does not match the wallet' },
};

/**
 * What the wallet recorded, and what was refused. The two are kept apart on purpose: an audit entry is on the
 * ledger and is checked here against the wallet's stored head; a refusal left nothing on the ledger and is only
 * what Scout's process reported.
 */
export function renderRecord(state: State): string {
  const { config, session, history, owner } = state;
  if (phaseOf(state) !== 'ready' || state.ui.tab !== 'record' || !config || !session || !owner) return '';
  if (!history) {
    return `<p class="muted">${state.historyError ? esc(`The record could not be read: ${state.historyError}`) : 'Reading the record…'}</p>`;
  }
  const completeness = state.catchingUp ? { tone: 'muted' as Tone, label: 'Catching up' } : COMPLETENESS[history.status]!;
  const entries = [...history.entries].reverse();
  const names = Object.fromEntries(config.vendors.map((vendor) => [vendor.address, vendor.name]));
  // Who did it, by name where the page knows the key.
  const actors: Record<string, string> = {
    [config.agent.signer]: 'Scout', ...Object.fromEntries(state.own.map((agent) => [agent.signer, agent.name])),
    [owner.address]: 'You',
  };
  return `<div class="section-head"><p>Every payment and every change you make is written by the wallet into a chain of hashes. This page
      rebuilt that chain and compared it with the wallet itself: ${esc(history.detail)}.</p>
      <span class="badge ${completeness.tone}" data-testid="history-status">${esc(completeness.label)}</span></div>
    ${state.catchingUp ? '<p class="small muted">The newest entries are being read from the network. This takes a few seconds.</p>' : ''}
    ${history.status !== 'verified' && !state.catchingUp ? `<p class="banner ${completeness.tone}">Do not treat this list as the whole record.
      ${history.indexer ? `The indexer reports: ${esc(history.indexer.status)}, ${esc(history.indexer.detail)}.` : ''}</p>` : ''}
    <h3>On the ledger</h3>
    ${entries.length ? `<div class="table-wrap"><table data-testid="entries"><thead><tr><th>#</th><th>When</th><th>What</th><th>By</th><th></th></tr></thead><tbody>
      ${entries.map((record) => {
    const text = describeOutcome(record.entry.outcome, config.asset, names);
    return `<tr data-kind="${esc(record.entry.outcome.kind)}"><td>${esc(record.entry.sequence)}</td><td>${esc(utc(record.entry.timestamp))}</td>
          <td><strong>${esc(text.title)}</strong><br /><span class="small muted">${esc(text.detail)}</span></td>
          <td>${actors[record.entry.actor] ? esc(actors[record.entry.actor]) : addr(record.entry.actor)}</td>
          <td>${tx(record.transaction, config.explorer)}${copyControl(record.transaction, 'the transaction hash', state.ui.copiedValue)}</td></tr>`;
  }).join('')}</tbody></table></div>` : '<p>Nothing yet. After an agent buys, or you change the wallet, the payment or change appears here.</p>'}
    <h3>Refused</h3>
    <p class="muted small">These are not on the ledger. An agent asks the wallet before it signs, so a refused purchase is never
      sent and has no transaction. They are listed as the sample agent reported them.</p>
    ${state.attempts.length ? `<div class="table-wrap"><table data-testid="attempts"><thead><tr><th>When</th><th>What</th><th>Why</th></tr></thead><tbody>
      ${[...state.attempts].reverse().map((attempt) => `<tr data-error="${esc(attempt.error ?? '')}" data-status="${esc(attempt.status)}">
        <td>${esc(attempt.recorded_at.slice(0, 16).replace('T', ' '))} UTC</td>
        <td>${attempt.status === 'declined' ? 'Refused by the seller' : 'Blocked by the wallet'}<br /><span class="small muted">${esc((attempt.detail ?? '').split('. ')[0])}</span></td>
        <td class="small">${esc(explainRefusal(attempt.error))}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">None.</p>'}
    <div class="details">
      <button class="ghost" data-action="toggle-details" aria-expanded="${state.ui.details}">${state.ui.details ? 'Hide addresses and rules' : 'Show addresses and rules'}</button>
      ${state.ui.details ? `<dl class="facts">
        <dt>Network</dt><dd>${esc(config.passphrase)}</dd>
        <dt>Your account</dt><dd>${addrCopy(owner.address, config.explorer, state.ui.copiedValue, 'your account')}</dd>
        <dt>Your wallet contract</dt><dd>${addrCopy(session.wallet, config.explorer, state.ui.copiedValue, 'the wallet')}</dd>
        <dt>Agent registry</dt><dd>${addrCopy(config.agent_registry, config.explorer, state.ui.copiedValue, 'the agent registry')}</dd>
        <dt>Verification registry</dt><dd>${addrCopy(config.verification_registry, config.explorer, state.ui.copiedValue, 'the verification registry')}</dd>
        <dt>${esc(config.asset.code)} asset contract</dt><dd>${addrCopy(config.asset.contract, config.explorer, state.ui.copiedValue, 'the asset contract')}, issued by ${addrCopy(config.asset.issuer, config.explorer, state.ui.copiedValue, 'the issuer')}</dd>
        <dt>Wallet code</dt><dd><code title="${esc(config.wallet_wasm_hash)}">${esc(config.wallet_wasm_hash.slice(0, 16))}…</code></dd>
        ${config.vendors.map((vendor) => `<dt>${esc(vendor.name)} is paid at</dt><dd>${addrCopy(vendor.address, config.explorer, state.ui.copiedValue, vendor.name)}</dd>`).join('')}
      </dl>
      ${state.policies.map(({ hash, policy, state: stored }) => `<div class="policy" data-testid="policy" data-status="${policyStatus(policy, stored, state.now)}">
        <p><strong>Allowance ${esc(hash.slice(0, 12))}…</strong> <span class="badge muted">${esc(policyStatus(policy, stored, state.now))}</span></p>
        <ul class="small">${policySentences(policy, config.asset, state.now).map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
      </div>`).join('')}` : ''}
    </div>`;
}
