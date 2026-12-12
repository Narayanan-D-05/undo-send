import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { UndoSend } from "./client.js";
import { chainTime, type Provider, type SettingsDeployment } from "./settings.js";

// Node-only helpers: configuration from the environment, persisting the
// Settings deployment, and wiring up a provider and wallets.

export const ROLES = ["sender", "recipient", "poisoner", "keeper", "treasury"] as const;
export type Role = (typeof ROLES)[number];

export function loadEnv(): void {
  for (const path of ["../.env", ".env.local", ".env"]) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }
}

/** A local devnet when INDEXER_URL is set (by `just test`), else Preprod. */
export function isDevnet(): boolean {
  loadEnv();
  return (process.env.INDEXER_URL ?? "").trim() !== "";
}

export function createProvider(): Provider {
  if (isDevnet()) {
    const admin = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
    return new YaciProvider(process.env.INDEXER_URL!.trim(), admin);
  }
  const id = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (!id) throw new Error("Set BLOCKFROST_PROJECT_ID in off-chain/.env.local");
  if (!id.startsWith("preprod")) {
    throw new Error("BLOCKFROST_PROJECT_ID must be a preprod project id");
  }
  return new BlockfrostProvider(id);
}

/**
 * The network to build for. A devnet restarts with a new genesis, so its slot
 * clock is read from the chain.
 */
export async function resolveNetwork(provider: Provider): Promise<NetworkInput> {
  if (!isDevnet()) return "preprod";
  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // No genesis endpoint: keep the devnet default of 1 s slots.
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

/** The wallet whose phrase is in `<ROLE>_MNEMONIC`. */
export async function createWallet(role: Role, provider: Provider): Promise<MeshWallet> {
  loadEnv();
  const name = `${role.toUpperCase()}_MNEMONIC`;
  const words = (process.env[name] ?? "").trim().split(/\s+/);
  if (words.length < 12) {
    throw new Error(`Set ${name} in off-chain/.env.local (node scripts/gen-wallets.mjs)`);
  }
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: provider as BlockfrostProvider | YaciProvider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

/** Public chain data, safe to commit. */
export const DEPLOYMENT_FILE = "deployment.preprod.json";

export function loadDeployment(path = DEPLOYMENT_FILE): SettingsDeployment | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8")) as SettingsDeployment;
}

export function saveDeployment(
  deployment: SettingsDeployment,
  path = DEPLOYMENT_FILE,
): void {
  writeFileSync(path, `${JSON.stringify(deployment, null, 2)}\n`);
}

export async function createClient(
  provider: Provider,
  path = process.env.DEPLOYMENT ?? DEPLOYMENT_FILE,
): Promise<UndoSend> {
  const deployment = loadDeployment(path);
  if (!deployment) throw new Error(`${path} is missing: run settings-init first`);
  return new UndoSend({ provider, network: await resolveNetwork(provider), deployment });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until a submitted tx is on chain and, with `address`, until that address
 * lists one of its outputs: an indexer can serve a tx before its address index.
 */
export async function waitForTx(
  provider: Provider,
  txHash: string,
  address?: string,
  timeoutMs = 600_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (
        (await provider.fetchUTxOs(txHash)).length > 0 &&
        (address === undefined ||
          (await provider.fetchAddressUTxOs(address)).some((u) => u.input.txHash === txHash))
      )
        return;
    } catch {
      // not indexed yet
    }
    await wait(5000);
  }
  throw new Error(`tx ${txHash} was not confirmed in time`);
}

/** Wait until the chain's latest block is past `time` (POSIX ms). */
export async function waitUntil(provider: Provider, time: number): Promise<void> {
  const ms = time - Date.now();
  if (ms > 0) await wait(ms);
  const deadline = Date.now() + 600_000;
  for (;;) {
    try {
      if ((await chainTime(provider)) > time) return;
    } catch {
      // one failed read must not end a long wait: ask again
    }
    if (Date.now() > deadline) throw new Error("the chain did not advance in time");
    await wait(5000);
  }
}
