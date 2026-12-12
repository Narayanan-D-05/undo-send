# Undo Send

Send ADA or any Cardano token so that it can only be received by someone who
holds the destination key. If nobody claims it, it comes back.

A payment is locked at a script and leaves it in one of three ways: the
recipient **claims** it, the sender **cancels** it, or after expiry anyone can
**return** it to the sender. First-time recipients get a cancel window, which
gives the sender time to notice a poisoned or mistyped address. Recipients who
have claimed before are trusted through an on-chain receipt and claim at once.

The full rules are in [spec/undo_send.md](spec/undo_send.md).

## Deployed on Preprod

| | |
|---|---|
| Script address | `addr_test1wzdmy453xsczxf6kxdwlx26ss7p3jjnnuqtz3shlhv5ww6srpvgt9` |
| Script hash, also the policy id of send tags and trust receipts | `9bb256913430232756335df32b508783194a73e01628c2ffbb28e76a` |
| Settings NFT policy id | `a37b3dc5a8ed48ad0ae0c7c6a7321f2453c3cd7642cffff44a4452b9` |
| Settings address | `addr_test1wz3hk0w94rk53tg2urrudfejruj98s7dwepvlll5ffz99wgkmrhf3` |
| Launch transaction | [`01cebc89…e363c8`](https://preprod.cardanoscan.io/transaction/01cebc8996b50d370227458bfd8324708ef8d750b5c0646f00b637cf0fe363c8) |

[`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json) holds
what the SDK needs to use this instance. Every transaction of the test runs is
listed in [docs/preprod-runs.md](docs/preprod-runs.md).

## Layout

| Path | What |
|---|---|
| `on-chain/validators/undo_send.ak` | the validator and its tests (Aiken, Plutus V3) |
| `off-chain/src/client.ts` | the SDK: send, batch send, claim, cancel, refund, trust |
| `off-chain/src/keeper.ts`, `notify.ts`, `cli.ts` | refund keeper, webhook notifications, command line |
| `on-chain/validators/agent_receiver.ak`, `off-chain/src/agent.ts` | example agent wallet that receives sends |
| `off-chain/src/e2e.integration.test.ts` | end-to-end scenarios, on a devnet or on Preprod |
| `frontend/` | the web app (Vite, React, three.js) |

## Web app

A landing page and, at `/app`, the app itself: send, outbox, inbox and trusted
recipients, with your payments drawn on the rail as they wait. It talks to the
deployed Preprod instance through any CIP-30 wallet set to Preprod.
`just frontend` builds the contracts first, so it needs the tools listed under
[Build and test](#build-and-test).

```bash
cp frontend/.env.example frontend/.env.local
# set VITE_BLOCKFROST_PROJECT_ID to a Preprod project id from blockfrost.io
just frontend                       # http://localhost:5173
```

`/app?demo=1` adds two buttons: one fills in an address nobody holds a key for,
the other tries to claim your own send before its window opens, so you can watch
the network refuse it.

The project id is compiled into the pages, so anyone who can open a hosted build
can read it. Use a key that is only for Preprod.

## Build and test

Needs Node 22+, Aiken 1.1.24, `just` and, for the end-to-end run,
[Yaci DevKit](https://devkit.yaci.xyz) (Linux x64 or macOS; on Windows use WSL):
`npm install -g @bloxbean/yaci-devkit@0.12`.

```bash
just build
just test          # validator tests, SDK unit tests, end-to-end on a local chain
```

`just test` starts a throwaway Yaci devnet, runs every end-to-end scenario on it
with throwaway wallets, and tears it down. It needs no keys and no funds, so
anyone can reproduce it. It takes about 25 minutes, mostly waiting out the
pause proposals and expiry times.

## Proof on Preprod

The devnet is for reproducing. **The proof that this works on a public network
is on Preprod**: [docs/preprod-runs.md](docs/preprod-runs.md) lists every
transaction, each one checkable on Cardanoscan.

## Run it on Preprod yourself

```bash
cd off-chain
npm install
node scripts/gen-wallets.mjs        # writes .env.local with throwaway wallets
# add BLOCKFROST_PROJECT_ID to .env.local (a Preprod project from blockfrost.io)
# fund the SENDER address at the Cardano testnet faucet (Preprod)
just e2e                            # every scenario, real transactions, ~35 min
```

`just e2e` writes each transaction hash to `off-chain/e2e-report.md`. It uses
its own Settings instance with a 1 minute delay and 2 minute minimum expiry.
Attacks are built without local evaluation and submitted, so the rejections it
asserts come from the Preprod node.
Your first run launches that test instance from your own wallets, which adds
about a minute.

To use the deployed instance (10 minute delay, 1 hour minimum expiry):

```bash
just send <address> <lovelace>
just inbox
just claim <txhash#ix>
just keeper
```

`just settings-init` launches an instance of your own; move
`off-chain/deployment.preprod.json` away first.
On the deployed instance, `pause` and `unpause` need its admin key; `send`,
`inbox`, `claim` and `keeper` work for anyone.

`just send-token`, `batch`, `refund`, `cancel`, `outbox` and, with the admin
key, `pause` and `unpause` work the same way. Run `just` to list everything.

## Agent wallets

A recipient can be a script. It approves a claim by running, as a withdraw-0
from its own account (contracts-library `authorization`). `agent_receiver` is
the smallest example: its operator key decides.

```bash
export WALLET=recipient          # the agent's operator
just agent                       # the agent's address
just agent-register              # once: registers its account (2 ADA deposit)
just send <agent address> <lovelace> --script   # from the sender: unset WALLET
just agent-claim <txhash#ix>
just agent-sweep                 # move claimed funds to the operator
```

## Notifications

`just notify` watches pending sends and POSTs one JSON object per event
(`created`, `claim_open`, `expired`, `settled`) to `NOTIFY_WEBHOOK_URL`, from
which you can fan out to email, chat or push. Set `NOTIFY_ADDRESS` to limit it
to one address. A failed delivery is retried on the next pass.

## SDK

```ts
const client = new UndoSend({ provider, network: "preprod", deployment });
await client.send(wallet, { to, assets: [{ unit: "lovelace", quantity: 10_000_000n }] });
```

## Known limits

- **Exchange deposit addresses** cannot claim. Send directly to an exchange.
- **The recipient needs some ADA** to pay the claim fee and put up collateral.
- **Small fees cost more than they say.** A ledger output holds at least about
  1 ADA, so the claimer tops up a smaller protocol fee to that amount.
- **A send carrying tokens pays no ADA fee**, only a share of each token.
- **Trust means "claimed once before"**, not "is who you think". A sender can
  revoke it.
- **The claimer pays the min-ADA of the trust receipt** sent to the sender.
- **Script senders** are accepted by the validator but the SDK only sends from
  key wallets.
- **Notifications are webhook only**; there is no browser push.
- **The web app uses Blockfrost only**, on Preprod only.
- **The look-alike warning and the trusted list know only this browser.** A
  trust receipt stores a hash of the recipient, so the chain cannot name them.
- **`XMLHttpRequest is not defined`** from a command means a Blockfrost request
  got no response: the Mesh provider hides the network error. Run it again.
- The contracts-library packages are pre-release and unaudited, and so is this.

## Third-party code

- Scaffold by [cardano-init](https://github.com/input-output-hk/cardano-init)
  (first commit), including `devnet/`.
- Settings and `is_authorized` from
  [contracts-library](https://github.com/input-output-hk/contracts-library).
- Aiken stdlib and fuzz, MeshJS, blakejs.
- Web app, used as published packages: React, Vite and its React, wasm and
  node-polyfill plugins, three.js, Astryx (core and neutral theme), StyleX,
  Hairline figures (`@lucasmarkes/hairline`), buffer and process (all MIT), and
  the Schibsted Grotesk and DM Mono fonts (SIL OFL 1.1). Vitest for tests.
