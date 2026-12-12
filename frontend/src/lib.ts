// Pure helpers for the UI: formatting, amount parsing and the look-alike check.

export const short = (address: string) => `${address.slice(0, 14)}…${address.slice(-6)}`;

export function formatUnit(unit: string): string {
  if (unit === "lovelace") return "ADA";
  const name = unit.slice(56);
  const text = (name.match(/../g) ?? []).map((h) => String.fromCharCode(parseInt(h, 16))).join("");
  return /^[\x20-\x7e]+$/.test(text) ? text : `${unit.slice(0, 8)}…`;
}

/** Lovelace shown as ADA; tokens in their base units. */
export function formatQuantity(unit: string, quantity: bigint): string {
  if (unit !== "lovelace") return quantity.toLocaleString("en-US");
  const whole = (quantity / 1_000_000n).toLocaleString("en-US");
  const part = (quantity % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return part ? `${whole}.${part}` : whole;
}

export function parseQuantity(unit: string, text: string): bigint | null {
  const decimals = unit === "lovelace" ? 6 : 0;
  const match = text.trim().match(/^(\d+)(?:\.(\d*))?$/);
  if (!match || (match[2] ?? "").length > decimals) return null;
  const value = BigInt(match[1]! + (match[2] ?? "").padEnd(decimals, "0"));
  return value > 0n ? value : null;
}

export function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s >= 86_400) return `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h`;
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The address a new one imitates, if any: a different address that starts or
 * ends the same way. Poisoners mint these so a glance at the history passes.
 */
export function lookalikeOf(address: string, known: readonly string[]): string | null {
  // Past "addr_test1q"/"addr1q", which every address shares.
  const head = (a: string) => a.slice(a.indexOf("1") + 2, a.indexOf("1") + 6);
  const tail = (a: string) => a.slice(-4);
  return (
    known.find((k) => k !== address && (head(k) === head(address) || tail(k) === tail(address))) ??
    null
  );
}

/** An error as a sentence: a node's refusal arrives as nested JSON. */
export function explain(err: unknown): string {
  const text = String((err as { message?: string })?.message ?? JSON.stringify(err));
  const script = text.match(/ValidationTagMismatch|PlutusFailure|ScriptWitnessNotValidating/);
  if (script) return `The network refused it: the contract did not approve (${script[0]}). `;
  if (/declin|reject|cancel/i.test(text) && text.length < 200) return "Signing was cancelled in the wallet.";
  return text.slice(0, 240);
}

export const explorer = (txHash: string) => `https://preprod.cardanoscan.io/transaction/${txHash}`;
