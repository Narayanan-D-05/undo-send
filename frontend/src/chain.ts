// Everything that touches the chain: the SDK client, CIP-30 wallets and what
// this browser remembers. No mock data anywhere: it all comes from Preprod.
import { BlockfrostProvider, TxBuilder, type TxWallet } from "@meshsdk/core";
import { UndoSend } from "@undo-send/sdk";
import deployment from "@deployment";

const projectId = (import.meta.env.VITE_BLOCKFROST_PROJECT_ID ?? "").trim();
export const configured = projectId.startsWith("preprod");

export const provider = new BlockfrostProvider(projectId || "preprod-missing");
export const client = new UndoSend({ provider, network: "preprod", deployment });

type Cip30 = { name: string; icon: string; enable(): Promise<TxWallet & { getNetworkId(): Promise<number> }> };

/** The CIP-30 wallets the browser has injected. */
export function installedWallets(): { key: string; name: string; icon: string }[] {
  const injected = (window as unknown as { cardano?: Record<string, Partial<Cip30>> }).cardano ?? {};
  return Object.entries(injected)
    .filter(([, w]) => typeof w?.enable === "function")
    .map(([key, w]) => ({ key, name: w.name ?? key, icon: w.icon ?? "" }));
}

export type Session = {
  name: string;
  wallet: TxWallet;
  address: string;
  /** Balance by unit. */
  balance: Record<string, bigint>;
};

export async function read(name: string, wallet: TxWallet): Promise<Session> {
  const builder = new TxBuilder({ network: "preprod", provider });
  const { changeAddress, utxos } = await builder.readPayer(wallet);
  const balance: Record<string, bigint> = {};
  for (const utxo of utxos) {
    for (const [unit, quantity] of Object.entries(utxo.value)) {
      balance[unit] = (balance[unit] ?? 0n) + (quantity as bigint);
    }
  }
  return { name, wallet, address: changeAddress, balance };
}

export async function connect(key: string): Promise<Session> {
  const injected = (window as unknown as { cardano: Record<string, Cip30> }).cardano[key]!;
  const api = await injected.enable();
  if ((await api.getNetworkId()) !== 0) {
    throw new Error("Switch the wallet to the Preprod testnet, then connect again");
  }
  return read(injected.name ?? key, api);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until a submitted transaction is on chain. */
export async function confirm(txHash: string): Promise<void> {
  for (let tries = 0; tries < 60; tries++) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await wait(5000);
  }
  throw new Error("Submitted, but not confirmed after 5 minutes. Check the explorer.");
}

// Addresses this browser has paid, for the look-alike check and the trust list.
// Trust receipts hold a hash of the recipient, so the chain cannot name them.
const key = (sender: string) => `undo-send:paid:${sender}`;

export function paid(sender: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key(sender)) ?? "[]") as string[];
  } catch {
    return [];
  }
}

export function remember(sender: string, recipient: string): void {
  localStorage.setItem(key(sender), JSON.stringify([...new Set([recipient, ...paid(sender)])]));
}
