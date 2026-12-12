import type { TxWallet } from "@meshsdk/core";

import type { UndoSend } from "./client.js";
import { chainTime, type Provider } from "./settings.js";

/**
 * One pass of the refund keeper: return every expired send to its sender, one
 * transaction each. A failure is logged and left for the next pass, so running
 * it again is harmless. `confirm` runs after each refund, before the next.
 */
export async function keeperPass(
  client: UndoSend,
  provider: Provider,
  wallet: TxWallet,
  confirm: (txHash: string) => Promise<void>,
  only: (ref: string) => boolean = () => true,
): Promise<{ ref: string; txHash: string }[]> {
  const now = await chainTime(provider);
  const done: { ref: string; txHash: string }[] = [];
  for (const send of await client.pending()) {
    if (send.expiresAt >= now || !only(send.ref)) continue;
    try {
      const txHash = await client.refund(send, wallet);
      await confirm(txHash);
      done.push({ ref: send.ref, txHash });
      console.log(`refunded ${send.ref} in ${txHash}`);
    } catch (err) {
      console.error(`refund of ${send.ref} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return done;
}
