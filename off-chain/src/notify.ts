import type { PendingSend, UndoSend } from "./client.js";
import { paymentCredential } from "./data.js";
import { chainTime, type Provider } from "./settings.js";

// Notifications for pending sends, delivered as JSON to a webhook (from which
// email, chat or push can be fanned out).

export type NotifyEvent = {
  /** `settled`: claimed, cancelled or refunded. */
  type: "created" | "claim_open" | "expired" | "settled";
  ref: string;
  senderAddress: string;
  recipientAddress: string;
  assets: { unit: string; quantity: string }[];
  claimOpensAt: number;
  expiresAt: number;
};

/** What has already been announced, by send ref. Plain JSON, so it persists. */
export type NotifyState = Record<
  string,
  { send: Omit<NotifyEvent, "type">; claimOpen: boolean; expired: boolean }
>;

/** The events between what was announced and what is pending now. */
export function diffSends(
  previous: NotifyState,
  pending: PendingSend[],
  now: number,
  /** Only sends this address sends or receives. */
  watch?: string,
): { events: NotifyEvent[]; state: NotifyState } {
  const mine = watch ? paymentCredential(watch).hash : undefined;
  const events: NotifyEvent[] = [];
  const state: NotifyState = {};
  for (const s of pending) {
    if (
      mine &&
      paymentCredential(s.senderAddress).hash !== mine &&
      paymentCredential(s.recipientAddress).hash !== mine
    ) {
      continue;
    }
    const send = {
      ref: s.ref,
      senderAddress: s.senderAddress,
      recipientAddress: s.recipientAddress,
      assets: s.assets.map((a) => ({ unit: a.unit, quantity: a.quantity.toString() })),
      claimOpensAt: s.claimOpensAt,
      expiresAt: s.expiresAt,
    };
    const before = previous[s.ref];
    const expired = now >= s.expiresAt;
    const claimOpen = now > s.claimOpensAt && !expired;
    if (!before) events.push({ type: "created", ...send });
    if (claimOpen && !before?.claimOpen) events.push({ type: "claim_open", ...send });
    if (expired && !before?.expired) events.push({ type: "expired", ...send });
    state[s.ref] = { send, claimOpen: claimOpen || !!before?.claimOpen, expired };
  }
  for (const [ref, before] of Object.entries(previous)) {
    if (!state[ref]) events.push({ type: "settled", ...before.send });
  }
  return { events, state };
}

export function webhook(url: string): (event: NotifyEvent) => Promise<void> {
  return async (event) => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`webhook answered ${response.status}`);
  };
}

/**
 * Announce what changed since `previous`. A send whose delivery failed keeps its
 * old state, so the next pass tries again.
 */
export async function notifyPass(
  client: UndoSend,
  provider: Provider,
  previous: NotifyState,
  deliver: (event: NotifyEvent) => Promise<void>,
  watch?: string,
): Promise<NotifyState> {
  const now = await chainTime(provider);
  const { events, state } = diffSends(previous, await client.pending(), now, watch);
  for (const event of events) {
    try {
      await deliver(event);
    } catch (err) {
      console.error(
        `notification ${event.type} ${event.ref} failed:`,
        err instanceof Error ? err.message : err,
      );
      const before = previous[event.ref];
      if (before) state[event.ref] = before;
      else delete state[event.ref];
    }
  }
  return state;
}
