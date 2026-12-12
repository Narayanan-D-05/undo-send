import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { BlockfrostProvider, MeshWallet } from "@meshsdk/core";

import { UndoSend } from "./client.js";
import { chainTime, type Provider, type SettingsDeployment } from "./settings.js";

// Node-only helpers: configuration from the environment, persisting the
// Settings deployment, and wiring up a provider and wallets.

export const NETWORK = "preprod";
export const ROLES = ["sender", "recipient", "poisoner", "keeper", "treasury"] as const;
export type Role = (typeof ROLES)[number];

export function loadEnv(): void {
  for (const path of ["../.env", ".env.local", ".env"]) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }
}

export function createProvider(): BlockfrostProvider {
  loadEnv();
  const id = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (!id) throw new Error("Set BLOCKFROST_PROJECT_ID in off-chain/.env.local");
  if (!id.startsWith(NETWORK)) {
    throw new Error(`BLOCKFROST_PROJECT_ID must be a ${NETWORK} project id`);
  }
  return new BlockfrostProvider(id);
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
    fetcher: provider as BlockfrostProvider,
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

export function createClient(provider: Provider, path = DEPLOYMENT_FILE): UndoSend {
  const deployment = loadDeployment(path);
  if (!deployment) throw new Error(`${path} is missing: run settings-init first`);
  return new UndoSend({ provider, network: NETWORK, deployment });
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
  while ((await chainTime(provider)) <= time) {
    if (Date.now() > deadline) throw new Error("the chain did not advance in time");
    await wait(5000);
  }
}
