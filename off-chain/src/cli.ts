import { readFileSync } from "node:fs";

import type { BuiltTx, MeshWallet } from "@meshsdk/core";

import type { PendingSend, UndoSend } from "./client.js";
import type { UndoParams } from "./data.js";
import { keeperPass } from "./keeper.js";
import {
  createClient,
  createProvider,
  createWallet,
  DEPLOYMENT_FILE,
  loadDeployment,
  NETWORK,
  type Role,
  ROLES,
  saveDeployment,
  waitForTx,
  waitUntil,
} from "./node.js";
import { launchSettings, settingsRefFor } from "./settings.js";

// The wallet is chosen with WALLET=sender|recipient|poisoner|keeper|treasury
// (each command has a sensible default).

const USAGE = `commands:
  status
  settings-init                          launch the Settings instance (keeper is admin)
  pause | unpause
  send <address> <lovelace> [delayMs] [expiresMs]
  send-token <address> <unit> <qty> [delayMs] [expiresMs]
  batch <file.csv>                       lines of address,lovelace
  inbox | outbox
  claim | cancel | refund <txhash#ix>
  keeper [--once]
  trusted <recipientAddress> | revoke <recipientAddress>`;

const provider = createProvider();
/** Also wait for the signer's address, so the next command sees fresh UTxOs. */
const confirm = async (txHash: string, wallet: MeshWallet) =>
  waitForTx(provider, txHash, await wallet.getChangeAddress());

function walletFor(fallback: Role): Promise<MeshWallet> {
  const role = (process.env.WALLET ?? fallback) as Role;
  if (!ROLES.includes(role)) throw new Error(`WALLET must be one of ${ROLES.join("|")}`);
  return createWallet(role, provider);
}

async function sign(built: BuiltTx, wallet: MeshWallet): Promise<string> {
  await built.sign();
  await built.submit();
  await confirm(built.txHash, wallet);
  return built.txHash;
}

const report = (what: string, txHash: string) =>
  console.log(`${what}: ${txHash}\n  https://preprod.cardanoscan.io/transaction/${txHash}`);

function number(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${name} must be a whole number`);
  return n;
}

function required(value: string | undefined): string {
  if (value === undefined) throw new Error(USAGE);
  return value;
}

async function find(client: UndoSend, ref: string): Promise<PendingSend> {
  const send = (await client.pending()).find((s) => s.ref === ref);
  if (!send) throw new Error(`No pending send ${ref}`);
  return send;
}

function show(sends: PendingSend[]): void {
  if (sends.length === 0) console.log("nothing pending");
  for (const s of sends) {
    const value = s.assets.map((a) => `${a.quantity} ${a.unit}`).join(", ");
    console.log(
      `${s.ref}\n  ${value}\n  from ${s.senderAddress}\n  to   ${s.recipientAddress}\n` +
        `  claim opens ${new Date(s.claimOpensAt).toISOString()}, ` +
        `expires ${new Date(s.expiresAt).toISOString()}${s.trusted ? " (trusted)" : ""}`,
    );
  }
}

/** The product defaults from the PRD, overridable for a test instance. */
function initialParams(treasury: string): UndoParams {
  const env = (name: string, fallback: number) => number(process.env[name], name) ?? fallback;
  return {
    pauseNewClaims: false,
    minUntrustedDelayMs: env("MIN_UNTRUSTED_DELAY_MS", 600_000),
    maxExpiryMs: env("MAX_EXPIRY_MS", 30 * 24 * 3_600_000),
    minExpiryMs: env("MIN_EXPIRY_MS", 3_600_000),
    feeBps: env("FEE_BPS", 10),
    feeMinLovelace: env("FEE_MIN_LOVELACE", 0),
    treasury,
    keeperTipLovelace: env("KEEPER_TIP_LOVELACE", 200_000),
  };
}

async function settingsInit(): Promise<void> {
  if (loadDeployment()) {
    throw new Error(`${DEPLOYMENT_FILE} exists: move it away to launch a new instance`);
  }
  const wallet = await walletFor("keeper");
  const treasury = await createWallet("treasury", provider);
  const { built, deployment } = await launchSettings({
    provider,
    wallet,
    network: NETWORK,
    params: initialParams(await treasury.getChangeAddress()),
  });
  const txHash = await sign(built, wallet);
  await waitForTx(provider, txHash, settingsRefFor(deployment, 0).address);
  report("Settings launched", txHash);
  saveDeployment(deployment);
}

async function setPaused(paused: boolean): Promise<void> {
  const client = createClient(provider);
  const wallet = await walletFor("keeper");
  const state = await client.settings.fetch();
  if (state.params.pauseNewClaims === paused && !state.pending) {
    console.log(`already paused = ${paused}`);
    return;
  }
  if (!state.pending) {
    const proposal = await client.settings.propose(wallet, {
      ...state.params,
      pauseNewClaims: paused,
    });
    const proposed = await sign(proposal.built, wallet);
    await waitForTx(provider, proposed, client.settings.ref.address);
    report("Proposed", proposed);
    console.log("Waiting for the proposal window to close (about 3 minutes)...");
    await waitUntil(provider, proposal.applyAfter);
  } else {
    await waitUntil(provider, state.pending.applyAfter);
  }
  const applied = await sign(await client.settings.apply(wallet), wallet);
  await waitForTx(provider, applied, client.settings.ref.address);
  report("Applied", applied);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status": {
      const client = createClient(provider);
      console.log(`script address ${client.address}\npolicy id      ${client.policyId}`);
      console.log((await client.settings.fetch()).params);
      return;
    }
    case "settings-init":
      return settingsInit();
    case "pause":
      return setPaused(true);
    case "unpause":
      return setPaused(false);
    case "send":
    case "send-token": {
      const token = command === "send-token";
      const rest = args.slice(token ? 3 : 2);
      const wallet = await walletFor("sender");
      const { txHash } = await createClient(provider).send(wallet, {
        to: required(args[0]),
        assets: [
          {
            unit: token ? required(args[1]) : "lovelace",
            quantity: BigInt(required(args[token ? 2 : 1])),
          },
        ],
        delayMs: number(rest[0], "delayMs"),
        expiresInMs: number(rest[1], "expiresMs"),
      });
      await confirm(txHash, wallet);
      return report(`Sent (${txHash}#0)`, txHash);
    }
    case "batch": {
      const requests = readFileSync(required(args[0]), "utf-8")
        .split(/\r?\n/)
        .filter((line) => line.trim() && !line.startsWith("#"))
        .map((line) => {
          const [to, lovelace] = line.split(",").map((part) => part.trim());
          return {
            to: required(to),
            assets: [{ unit: "lovelace", quantity: BigInt(required(lovelace)) }],
          };
        });
      const wallet = await walletFor("sender");
      const { txHash } = await createClient(provider).batchSend(wallet, requests);
      await confirm(txHash, wallet);
      return report(`Sent ${requests.length} payments`, txHash);
    }
    case "inbox":
    case "outbox": {
      const client = createClient(provider);
      const inbox = command === "inbox";
      const wallet = await walletFor(inbox ? "recipient" : "sender");
      const address = await wallet.getChangeAddress();
      return show(await (inbox ? client.listInbox(address) : client.listOutbox(address)));
    }
    case "claim":
    case "cancel":
    case "refund": {
      const client = createClient(provider);
      const send = await find(client, required(args[0]));
      const role = ({ claim: "recipient", cancel: "sender", refund: "keeper" } as const)[command];
      const wallet = await walletFor(role);
      const txHash = await client[command](send, wallet);
      await confirm(txHash, wallet);
      return report(command, txHash);
    }
    case "keeper": {
      const client = createClient(provider);
      const wallet = await walletFor("keeper");
      for (;;) {
        await keeperPass(client, provider, wallet, (tx) => confirm(tx, wallet)).catch((err) =>
          console.error(err instanceof Error ? err.message : err),
        );
        if (args.includes("--once")) return;
        await new Promise((r) => setTimeout(r, 30_000));
      }
    }
    case "trusted": {
      const client = createClient(provider);
      const sender = await (await walletFor("sender")).getChangeAddress();
      console.log(await client.isTrusted(sender, required(args[0])));
      return;
    }
    case "revoke": {
      const client = createClient(provider);
      const wallet = await walletFor("sender");
      const txHash = await client.revokeTrust(wallet, required(args[0]));
      await confirm(txHash, wallet);
      return report("Revoked", txHash);
    }
    default:
      throw new Error(USAGE);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
