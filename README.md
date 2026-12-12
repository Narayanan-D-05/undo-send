# Undo Send

Send ADA or any Cardano token so that it can only be received by someone who
holds the destination key. If nobody claims it, it comes back.

A payment is locked at a script and leaves it in one of three ways: the
recipient **claims** it, the sender **cancels** it, or after expiry anyone can
**return** it to the sender. First-time recipients get a cancel window, which
gives the sender time to notice a poisoned or mistyped address. Recipients who
have claimed before are trusted through an on-chain receipt and claim at once.

The full rules are in [spec/undo_send.md](spec/undo_send.md).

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
just e2e                            # every scenario, real transactions
```

`just e2e` writes each transaction hash to `off-chain/e2e-report.md`. It uses
its own Settings instance with a 1 minute delay and 2 minute minimum expiry.
Attacks are built without local evaluation and submitted, so the rejections it
asserts come from the Preprod node.

To use the protocol itself (10 minute delay, 1 hour minimum expiry):

```bash
just settings-init
just send <address> <lovelace>
just inbox
just claim <txhash#ix>
just keeper
```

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
