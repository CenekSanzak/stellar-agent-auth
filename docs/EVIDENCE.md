# Evidence of completion

This page is for whoever reviews the Instawards statement of work for Stellar Agent Auth. It lists, for each of the three deliverables, what was built and where to look. Every link goes to something that can be opened without installing anything.

Everything runs on Stellar Testnet. The money is a test asset, tUSD, issued for this project. It has no value.

| | |
| --- | --- |
| The demo, an app called Sumback | <https://stellar-agent-wallet.fly.dev/> ("Try as a guest" needs no wallet) |
| The code | <https://github.com/CenekSanzak/stellar-agent-auth> |
| Test results | [CI runs](https://github.com/CenekSanzak/stellar-agent-auth/actions/workflows/ci.yml); every change is tested before it is merged |
| Setup guide | [SETUP.md](SETUP.md) |
| A short video | [Two minutes, no sound](https://cdn.jsdelivr.net/gh/CenekSanzak/stellar-agent-auth@4ef3e563c9767166432a8bfdbacf7cc35cc5c0c4/docs/evidence/sumback-demo.mp4): one purchase allowed and three blocked, with the transactions listed [below](#the-video-and-the-run-it-shows) |

## Deliverable 1: a registry of agents and their checks

*A Stellar registry that records an agent, its signing account, and a time-limited check result from an approved verifier.*

Two contracts do this. The agent registry records each agent's signing account and who manages it. The verification registry records, for each agent, the latest result from an approved verifier, with the date it stops counting.

| | |
| --- | --- |
| Agent registry | [`CDQXY7OP…WBZLE63`](https://stellar.expert/explorer/testnet/contract/CDQXY7OPSHKQGEVCIJI6UITZPD7B7U2G7SJHK2TJNXTKSE4T5WBZLE63) |
| Verification registry | [`CDZDDHWQ…SRTV6RS`](https://stellar.expert/explorer/testnet/contract/CDZDDHWQNZBZ7JCI5THJGU76ZTAXUOB3BXIXMVZJFKQP2ZPJ3SRTV6RS) |
| The verifier was approved | [`aba47fa4…3795b1`](https://stellar.expert/explorer/testnet/tx/aba47fa4a4bfa844d26ed85a514a064099d4f8daacb6fe7aea5552ee863795b1) |
| An agent is registered | Agent 7, on 28 November 2026: [`186d5514…1edc10`](https://stellar.expert/explorer/testnet/tx/186d55143ed2b95b359e1fbbef3e1c15e7d369653e988af4ef00ff92971edc10) |
| Its check result is published | [`a7e522d6…3aaf29`](https://stellar.expert/explorer/testnet/tx/a7e522d6f52411480c3090234d0bd5c79c770b0f09c0d801762134b4233aaf29). It counts until 28 December 2026 |

**Screenshot.** The demo, showing the sample agent as verified, the checks behind that, and its allowance:

![The sample agent, verified, with an active allowance](evidence/agent-verified-with-allowance.png)

**What the verifier checked, and what it did not.** For agent 7 it confirmed that the agent's description is the one that was registered, and that its signing account exists on the network. It did not review the agent's code or anything else; the result says "unsupported" for those, and the wallet treats an unsupported check as not passed. The full list is in [verification coverage](VERIFICATION_COVERAGE.md).

**Tests for expired and invalid results.** These run automatically on every change; the latest results are in the CI runs linked above.

| What is tested | Where |
| --- | --- |
| A result stops counting at its expiry date, and when it is older than the wallet allows | `tests/integration/verification-flow.test.ts`: "denies a result at its expiry and beyond the maximum age, by ledger time" |
| A newer failed check replaces an earlier pass, and a revoked result stays revoked | the same file: "lets a newer failure replace a pass and makes revocation terminal" |
| Only an approved verifier can publish | the same file: "rejects publication by anyone other than an approved provider of the same mode" |
| A result stops counting when the agent's identity changes | the same file: "retires results and already signed publications when the identity changes" |
| A payment is refused when the result has expired | `contracts/smart-wallet`, in its own tests, and the `ResultExpired` reason in [the setup guide](SETUP.md#what-a-refusal-means) |

## Deliverable 2: a wallet the owner controls

*A Soroban smart wallet with payment limits, approved assets and recipients, an end date, pause, and revocation.*

Each owner has a wallet contract of their own. The owner puts money in and approves an allowance for one agent: how much per payment and per day, in which asset, to whom, and until when. The agent signs its payments with its own key. The wallet checks every payment against the allowance and against the agent's current check result, and refuses anything outside them.

### The video, and the run it shows

**[Watch the video](https://cdn.jsdelivr.net/gh/CenekSanzak/stellar-agent-auth@4ef3e563c9767166432a8bfdbacf7cc35cc5c0c4/docs/evidence/sumback-demo.mp4)** (two minutes, no sound; captions say what is happening). The file is [`docs/evidence/sumback-demo.mp4`](evidence/sumback-demo.mp4) in this repository. GitHub offers a file of that size for download only, so the link opens the same file, at the commit that added it, from a public mirror of GitHub that plays it in the browser.

It was recorded on 1 December 2026 on the hosted demo, as a guest. The owner gives the sample agent an allowance of **5 tUSD per purchase and 6 per day, at three approved sellers, for seven days**, and the wallet starts with 100 tUSD. Everything below is that one wallet, [`CBDAURDO…QGZESR7C`](https://stellar.expert/explorer/testnet/contract/CBDAURDOSXBG5ICI2GQSV5JUY25DFTGYKPQ2UGUYYEPDPA27QGZESR7C), and each transaction is the one the video shows.

| | What happened | On the ledger | Wallet balance |
| --- | --- | --- | --- |
| Allowance | The owner approved the allowance | Applied: [`25310c09…749075`](https://stellar.expert/explorer/testnet/tx/25310c09459d083004cf5a8e7182369890a3fc6035a0f64410cd2983af749075) | 100 |
| **Allowed** | The agent bought a brief for 1 tUSD from an approved seller | Applied: [`429ba960…c53b60`](https://stellar.expert/explorer/testnet/tx/429ba960e01d22a95e3b78d648d1a15bf53119909dcd1c6a8c26793744c53b60) | 100 → 99 |
| **Blocked: over the limit** | The agent tried to buy a dataset for 8 tUSD | Failed, `PaymentLimitExceeded`: [`6f59c8da…87960a`](https://stellar.expert/explorer/testnet/tx/6f59c8da1969c450373c501cea8626cf045ddd367a93a24292e9563f2f87960a) | 99, unchanged |
| **Blocked: unknown recipient** | The agent tried to pay 0.5 tUSD to a seller the owner had not approved, then bought from an approved one | Failed, `RecipientNotAllowed`: [`84b31fbc…b982af`](https://stellar.expert/explorer/testnet/tx/84b31fbcff9ee19b6e6f19aca51cbcfe19eb6c67a55f2008fb87864420b982af). The purchase that followed: [`011312bc…9e9fba`](https://stellar.expert/explorer/testnet/tx/011312bc3b6ab9edb6a2f4c46d8234dfbe46ef426d6bcc1e74e5defebf9e9fba) | 99 → 98 |
| Revocation | The owner ended the allowance | Applied: [`a33af89b…67bc7f`](https://stellar.expert/explorer/testnet/tx/a33af89bc099176a2469f9180c95cef3b13f296ac49dbc495225837c5b67bc7f) | |
| **Blocked: after revocation** | A payment the agent had signed before the allowance ended was submitted | Failed, `Revoked`: [`20d06bd6…b5e5d0`](https://stellar.expert/explorer/testnet/tx/20d06bd60e061ca7516923e4d984e36b0c28b3a5923c7ad48852ed4279b5e5d0) | 98, unchanged |

The wallet was created in [`a36e7194…f89bdf`](https://stellar.expert/explorer/testnet/tx/a36e7194f442bc043114a6781d9e5f60111605847d036ed4e066695e0bf89bdf) and funded by the demo's faucet in [`ac883f76…188c2e`](https://stellar.expert/explorer/testnet/tx/ac883f76bef9b17727be3c2c80879db0f2d988f05d9ae177cd169f7755188c2e). At the end it held 98 tUSD, and its own record of what happened was rebuilt from the ledger and matched what the wallet stores. The run's addresses and transactions are in [`evidence/demo-run.json`](evidence/demo-run.json).

**How to read a blocked payment.** In the app a blocked purchase is never sent: the agent asks the wallet first, is told no, and nothing reaches the ledger. That is what the video shows first, each time. So that there is also something on the ledger to look at, the same payment was then signed with the agent's key and submitted anyway. It shows in the explorer as a failed transaction: it was sent, the wallet contract refused it, and nothing moved. The reason is the wallet's own, read from the failed transaction, and the video's caption shows it as it happens.

The same wallet in the app, after the run:

![Activity in the demo: purchases paid and blocked](evidence/activity-paid-and-refused.png)

### The same cases, in a run anyone can repeat

The video's run needs the sample agent's key, which only the deployment's operator holds. A second run needs nothing but what is public, so anyone can repeat it; see [the setup guide](SETUP.md#repeat-the-acceptance-run). It makes its own owner, agent and wallet, and adds a fourth case, a payment while the wallet is paused. On 28 November 2026, with an allowance of 5 tUSD per payment and 20 per day to one recipient, and a wallet that started with 100 tUSD:

| | What happened | On the ledger | Wallet balance |
| --- | --- | --- | --- |
| **Allowed** | The agent paid 3 tUSD to the approved recipient | Applied: [`c101e432…cec17a`](https://stellar.expert/explorer/testnet/tx/c101e432d08c292f5529ca5dae962670a7bc16165df71e17eabd5836a4cec17a) | 100 → 97 |
| **Blocked: over the limit** | The agent tried to pay 8 tUSD | Failed, `PaymentLimitExceeded`: [`57bccc1b…3186d5`](https://stellar.expert/explorer/testnet/tx/57bccc1bbb6f2fe24717c2f9b8d330dc770526380f7e1fef55feedb6c03186d5) | 97, unchanged |
| **Blocked: unknown recipient** | The agent tried to pay 3 tUSD to someone the owner had not approved | Failed, `RecipientNotAllowed`: [`4060ce3c…dc43e1`](https://stellar.expert/explorer/testnet/tx/4060ce3c027b8f2e97becb2d1571c9181d40294ec756544b8e44412547dc43e1) | 97, unchanged |
| Pause | The owner paused the wallet | Applied: [`34cc6408…81a864`](https://stellar.expert/explorer/testnet/tx/34cc64081a93d3048f6f3e26eeddc1b7775b7a902211888dead4a1fcb581a864) | |
| **Blocked: paused** | A payment the agent had signed before the pause was submitted | Failed, `Paused`: [`bccd4676…a3635b`](https://stellar.expert/explorer/testnet/tx/bccd467626f966e7cbf474cf8a2e5df059942c8a99ee9f930401fd38f0a3635b) | 97, unchanged |
| Resume | The owner resumed the wallet | Applied: [`14fae717…e8815b`](https://stellar.expert/explorer/testnet/tx/14fae7174ce45ea5e8b2a1675f9322b0dcb10d0d852e49cd44a67b2847e8815b) | |
| Revocation | The owner revoked the allowance | Applied: [`4535be2e…8657ba`](https://stellar.expert/explorer/testnet/tx/4535be2e3d4527e8a5d402ebf70917bba0168a059ea2b1ae47990741e78657ba) | |
| **Blocked: after revocation** | A payment the agent had signed before the revocation was submitted | Failed, `Revoked`: [`b946ce2e…9822a2`](https://stellar.expert/explorer/testnet/tx/b946ce2e00567c662902032d8f6ea9890b22e105481e282cb5cec1f4399822a2) | 97, unchanged |

The wallet is [`CDA6MY2C…3GXOENDV`](https://stellar.expert/explorer/testnet/contract/CDA6MY2C6LUDOEDURJ5TTRW4ERTMDT5ORGGHFGQIQSUOYYMZ3GXOENDV). It was created in [`6cf52834…38eb84`](https://stellar.expert/explorer/testnet/tx/6cf52834dfaeedde66617036c6670e82bfdbf1174a285e72070d9f017138eb84), funded in [`458fab8a…b26d83`](https://stellar.expert/explorer/testnet/tx/458fab8ab95196346fbebae5fa0970424e15e9e443accda80e874c4591b26d83), and the allowance was approved in [`bd0300c7…f61040`](https://stellar.expert/explorer/testnet/tx/bd0300c7b9f99338041be4a53cd0709256c6dfa321a14fd091375e9716f61040). At the end it held 97 tUSD, the allowance was revoked, and the wallet's own record of what happened was rebuilt and matched what the wallet stores.

That wallet is [`CDA6MY2C…3GXOENDV`](https://stellar.expert/explorer/testnet/contract/CDA6MY2C6LUDOEDURJ5TTRW4ERTMDT5ORGGHFGQIQSUOYYMZ3GXOENDV). Every address and transaction of that run is in [`deployments/testnet/evidence.json`](../deployments/testnet/evidence.json).

## Deliverable 3: developer kit, demo, tests, deployment and guide

| | |
| --- | --- |
| Demo | <https://stellar-agent-wallet.fly.dev/>. Create a wallet, give an agent an allowance, and watch it pay and be refused. It works as a guest and with Freighter. Other Stellar wallets can be picked from a list; none of those was tried |
| Your own AI agent | Someone's own agent in Claude Code, Codex or another MCP host can be the wallet's agent. The page gives one sentence to paste into it. The tool it installs is the npm package [`stellar-agent-wallet`](https://www.npmjs.com/package/stellar-agent-wallet) |
| Developer kit | A TypeScript SDK (`packages/sdk`), a command-line tool (`packages/cli`), a package for paying web APIs over x402 (`packages/x402`), and the agent tool (`packages/mcp`). Each has a README |
| Tests | Unit tests, contract tests, tests on a local Stellar network with real signatures, and a browser test of the demo. All run in CI on every change. Counts and results are in [P8 validation](P8_VALIDATION.md) |
| Testnet deployment | The contract IDs above, the test asset and every role's public address are in [`deployments/testnet/manifest.json`](../deployments/testnet/manifest.json), with the transactions that made them. A script checks the record against the network: all 11 checks passed on 28 November 2026 |
| Setup guide | [SETUP.md](SETUP.md): try it, connect your own agent, run it on your machine, use the SDK, deploy your own. [OPERATIONS.md](OPERATIONS.md) covers who holds which key, upkeep and limits |

The wallet's record in the demo, rebuilt from the ledger and checked against the wallet:

![The wallet's record in the demo, verified](evidence/record-verified.png)

## What is not included

The statement of work excludes three things, and they are not claimed here:

- **A security audit.** Nobody outside the project has reviewed the contracts. Do not put real money behind them.
- **Every feature of ERC-8126 and ERC-8196.** The verifier performs three of ERC-8126's checks and reports the rest as unsupported. [ERC compatibility](erc-compatibility.md) lists what was adapted and what was left out.
- **A general consumer wallet.** The wallet pays in assets and to recipients the owner approved. It does not call arbitrary contracts.

Three limits a reviewer should know:

- The asset is a test asset. Nothing here was run on Stellar's public network.
- A web API that settles payments with the published x402 software, unchanged, refuses this wallet as a payer. The demo's sellers use this project's own settlement and accept it. Three outside sellers were tried on 27 November 2026 and all refused it; see [x402 validation](X402_VALIDATION.md).
- The demo is one small server. If it is down, the contracts and every wallet are still on Testnet, and the acceptance run can be repeated against a server anyone starts.
