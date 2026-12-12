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
| `off-chain/src/keeper.ts`, `cli.ts` | refund keeper and command line |
| `off-chain/src/e2e.integration.test.ts` | scenarios with real Preprod transactions |

## Build and test

Needs Node 22+, Aiken 1.1.24 and `just`.

```bash
just build
just test          # validator tests and SDK unit tests
```

## Run on Preprod

```bash
cd off-chain
npm install
node scripts/gen-wallets.mjs        # writes .env.local with throwaway wallets
# add BLOCKFROST_PROJECT_ID to .env.local (a Preprod project from blockfrost.io)
# fund the SENDER address at the Cardano testnet faucet (Preprod)
just e2e                            # every scenario, real transactions, ~25 min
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
- **Script recipients** (withdraw-0) are supported by the validator and tested
  in Aiken, but the SDK does not build their claim yet.
- The contracts-library packages are pre-release and unaudited, and so is this.

## Third-party code

- Scaffold by [cardano-init](https://github.com/input-output-hk/cardano-init)
  (first commit), including `devnet/`.
- Settings and `is_authorized` from
  [contracts-library](https://github.com/input-output-hk/contracts-library).
- Aiken stdlib and fuzz, MeshJS, blakejs.
