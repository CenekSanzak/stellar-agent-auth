<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/sumback-logo-dark.svg">
    <img src="docs/brand/sumback-logo.svg" alt="Sumback" width="340">
  </picture>
</p>

# Stellar AI Agent Verification & Authenticated Wallet

**Sumback** is the app: a wallet for your AI agent. **stellar-agent-auth**, this repository, is what it is built on: the contracts, the SDK and the services.

An AI agent needs to pay for data or API services without asking its owner to sign every payment. The owner funds a Stellar smart wallet and approves a policy: **up to 5 USDC per payment, 20 USDC per day, only to approved providers, for seven days**. The agent can make payments within those limits, and the owner can revoke access at any time.

The demo reproduces this scenario on Stellar Testnet using a clearly identified test asset, tUSD, which has no value. It shows a successful payment and rejected requests that exceed the budget, use an unapproved recipient, or arrive after revocation. This gives agent developers a concrete example they can integrate through the SDK.

| | |
| --- | --- |
| Try Sumback | **<https://stellar-agent-wallet.fly.dev/>**, as a guest, with nothing installed |
| What was delivered, with Testnet links | [Evidence of completion](docs/EVIDENCE.md) |
| Get started | [Setup guide](docs/SETUP.md) |
| Keys, upkeep and limits | [Operations](docs/OPERATIONS.md) |
| Contract IDs and how the deployment was made | [`deployments/testnet/manifest.json`](deployments/testnet/manifest.json) |

Nothing here has had a security audit, and nothing runs on Stellar's public network.

**Current status:** P0–P9 are implemented, and the demo is hosted at **<https://stellar-agent-wallet.fly.dev/>**, on Stellar Testnet. The Testnet release (P8) is recorded in [P8 validation](docs/P8_VALIDATION.md): the kept deployment is checked against the network, and an acceptance run shows one allowed payment and four refused ones as transactions on the ledger. A two-minute video of the demo is on the [evidence page](docs/EVIDENCE.md). The demo (`apps/demo`) is a wallet with allowances for AI agents: the owner's own agent, or Scout, a sample agent that buys from sample sellers over x402. It serves many visitors at once, each with a wallet of their own, and can be tried as a guest with nothing installed. It runs on a local network and against a Testnet deployment made with the real verifier ([ADR 0013](docs/decisions/0013-hosted-demo.md), [validation](docs/HOSTED_DEMO_VALIDATION.md), [how to run it](apps/demo/README.md), [how to host it](docs/HOSTING.md), [the Testnet record](deployments/testnet/demo.json)). Someone's own AI agent, in Claude Code, Codex or any MCP host, can use their wallet: they paste one sentence from the page into the agent, it creates a key of its own, registers and has itself verified, and they approve an allowance for it in the page. The model decides what to buy and the wallet decides whether it is paid for ([how to use it](packages/mcp/README.md), [ADR 0014](docs/decisions/0014-agent-over-mcp.md), [ADR 0015](docs/decisions/0015-bring-your-own-agent.md)). The earlier milestones follow. P7 added the first owner demo, since rebuilt as Scout ([ADR 0010](docs/decisions/0010-owner-demo.md), [P7 validation](docs/P7_VALIDATION.md)). P6 adds the indexer (`services/indexer`): it keeps a deployment's events in a SQLite file beyond the RPC's retention window, verifies each wallet's audit chain against the head the wallet stores, and reports missing history as incomplete, never as verified ([ADR 0009](docs/decisions/0009-durable-history.md), [P6 validation](docs/P6_VALIDATION.md)). P9 lets the wallet also pay as an account, so a service can pull its payment in its own call, and `execute pay` does it from the CLI ([ADR 0007](docs/decisions/0007-account-payment-path.md)). Each refusal has its own error code, and a policy can cap the total an agent may ever spend ([ADR 0008](docs/decisions/0008-error-codes.md)). All of it passes on a local network, and the wallet has paid on both paths on Testnet from a throwaway deployment ([P9 validation](docs/P9_VALIDATION.md)). Most of what P5 left open was closed before P8: a lost sponsor answer is recovered by asking the sponsor about the signed operation, the journal no longer depends on the working directory, a sponsor has a daily fee budget, and the CLI and services run from an installed package ([ADR 0011](docs/decisions/0011-sponsor-recovery-and-journal.md)). The wallet also pays x402-protected HTTP APIs: `packages/x402` adds the paying side, facilitators that accept a wallet as payer, and a check a payee can make on the paying agent, and the demo buys from a paid API with it ([ADR 0012](docs/decisions/0012-x402-and-payee-gate.md), [x402 validation](docs/X402_VALIDATION.md)). A facilitator run by someone else on the published x402 code refuses the wallet today. P5 adds the SDK transaction pipeline, a private fee sponsor and the `stellar-agent-auth` CLI, which runs the whole flow in [`examples/payment-flow.ts`](examples/payment-flow.ts); see [P5 validation](docs/P5_VALIDATION.md) for what it shows and what is still open. P4 added the smart wallet. An owner funds it and approves policies; each policy lets one verified agent signer make transfers capped per payment and per UTC day, to approved recipients, within a validity window. Every execution checks the live identity and verification result, owner actions and executions extend an on-chain audit hash chain, and pause, revocation and atomic replacement take effect immediately. See [the wallet decision](docs/decisions/0005-smart-wallet.md) and [P4 validation](docs/P4_VALIDATION.md). P3 added the verification registry and a limited verifier. An admin approves providers for live or fixture results. Providers publish results bound to a live agent revision in strict sequence, and revoke them. Consumers check a result against required checks, age and a risk threshold. The verifier checks metadata integrity, endpoint TLS and the signer account, and reports every other ERC-8126 check as unsupported. P2's agent registry and P1's shared types and authorization probe underpin it. See [verification coverage](docs/VERIFICATION_COVERAGE.md). See [development setup](docs/DEVELOPMENT.md) and [requirements](docs/REQUIREMENTS.md).

## Background

The idea for this project came while building **Algoria during the Stellar Pro Hackathon**, where we worked with a local wallet and started exploring how AI agents could safely interact with Stellar accounts.

During this work, we came across two recently finalized Ethereum standards:

- **ERC-8126 — AI Agent Verification**  
  [Read ERC-8126](https://eips.ethereum.org/EIPS/eip-8126)

- **ERC-8196 — AI Agent Authenticated Wallet**  
  [Read ERC-8196](https://eips.ethereum.org/EIPS/eip-8196)

Together, these ERCs introduce a model where AI agents can be verified and then given limited, policy-based authority to perform transactions without receiving unrestricted control over a user's wallet.

The project proposes to **implement these concepts natively on Stellar**, adapting the Ethereum-specific parts of the standards to Stellar accounts, Soroban smart contracts, Stellar assets, and programmable authorization.

The goal is to explore a Stellar-compatible implementation where AI agents can be verified and granted limited permissions such as spending limits, approved assets, approved contracts or addresses, expiration times, and revocation.

Rather than simply copying the Solidity implementations, the project would preserve the core behavior of ERC-8126 and ERC-8196 while designing the equivalent interfaces and flows around Stellar's architecture.

## What verification establishes

[ERC-8126](https://eips.ethereum.org/EIPS/eip-8126) assesses risks using registered agent metadata. Its checks cover tokens, media, code, web endpoints, and wallets. A provider's result describes the checks performed and the risks found at assessment time; its score runs from 0 to 100, with lower scores meaning lower risk.

A signature demonstrates control of the signing key. It does not prove that the agent's decisions are correct. A provider assessment does not guarantee future behavior. ERC-8126 also describes privacy proofs; the first release's evidence hashes do not provide those proofs.

[ERC-8196](https://eips.ethereum.org/EIPS/eip-8196) supplies the execution rules: check current verification before each action and enforce the owner's policy. Malicious wallet findings must block execution even if the overall score is acceptable. Verification and permission are both required.

The Stellar adaptation and deferred features are described in [ARCHITECTURE.md](ARCHITECTURE.md). Supported checks and missing coverage will be explicit, so an unperformed check is never presented as a pass.

## High-Level Architecture

```text
User / Wallet Owner
        ↓
Agent Verification Layer
(ERC-8126 inspired)
        ↓
Policy & Permission Layer
(ERC-8196 inspired)
        ↓
Soroban Smart Wallet
        ↓
Stellar Assets / Contracts
        ↓
Events & Audit History
```

The verification layer checks the AI agent's identity or attestations. The policy layer defines what the agent is allowed to do, such as spending limits, allowed assets, approved addresses, expiration, and revocation. The Soroban smart wallet enforces these rules before executing transactions.

## Deliverables

- **Stellar-compatible ERC-8126 implementation** for AI agent verification and attestations.
- **Stellar-compatible ERC-8196 implementation** for policy-based AI agent wallet authorization.
- **Soroban smart wallet contracts** with spending limits, allowlists, expiration, and revocation.
- **Agent verification + execution flow** demonstrating Verify → Authorize → Execute.
- **TypeScript SDK / CLI** for integrating and testing the contracts.
- **Testnet deployment and demo application** showing allowed and rejected agent transactions.
- **Open-source repository, tests, and documentation** for other Stellar developers.

## Grant milestones

These are proposed delivery targets. The scaffold is the starting point, not a completed milestone.

| Milestone | Deliverable | Evidence of completion |
| --- | --- | --- |
| 1. Agent registration and verification | Agent and verification registries, one provider integration, and a documented mapping to the EIPs. | A reproducible example registers an agent, publishes a result, and reads it back. Tests cover unauthorized publication, identity changes, expiry, and revocation. Documentation lists implemented and deferred checks. |
| 2. Policy-controlled payments | Wallet funding, per-payment and daily limits, approved recipients, expiry, owner pause, and revocation. | Automated signed tests demonstrate one permitted payment and all rejection cases listed in the architecture. A failed downstream call leaves balances and counters unchanged. |
| 3. Developer integration | TypeScript SDK, CLI, and one service-contract integration paid through the wallet. | A public example runs registration → verification → policy approval → payment → revocation from a documented setup. Both a transfer and the service call succeed; an unsupported method is rejected. |
| 4. Testnet demonstration | Demo application, audit history, deployment records, and developer documentation. | Published contract IDs, transaction links, a demo recording, and a repeatable walkthrough show the payment scenario. Audit events reconstruct the wallet's stored history hash. All milestone checks pass in CI. |

The architecture defines the acceptance cases for these milestones. Test fixtures will be labelled separately from real provider assessments.

## License

Apache License 2.0; see [LICENSE](LICENSE).
