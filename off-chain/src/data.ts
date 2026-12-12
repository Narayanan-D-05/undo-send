import {
  type Data,
  deserializeAddress,
  mConStr0,
  mConStr1,
  pubKeyAddress,
  scriptAddress,
  serializeAddressObj,
} from "@meshsdk/core";
import blake from "blakejs";

// Plutus data for on-chain/lib/us/types.ak and lib/protocol_settings.ak.
// Constructor and field order must match the Aiken definitions.

export type Credential = { kind: "key" | "script"; hash: string };

export type SendDatum = {
  senderAddress: string;
  recipientAddress: string;
  claimOpensAt: number;
  expiresAt: number;
  trusted: boolean;
  memoHash: string | null;
  sendId: string;
};

export type UndoParams = {
  pauseNewClaims: boolean;
  minUntrustedDelayMs: number;
  maxExpiryMs: number;
  minExpiryMs: number;
  feeBps: number;
  feeMinLovelace: number;
  treasury: string;
  keeperTipLovelace: number;
};

export const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
export const unhex = (value: string) => Uint8Array.from(Buffer.from(value, "hex"));
export const blake2b224 = (bytes: Uint8Array) => hex(blake.blake2b(bytes, undefined, 28));
export const blake2b256 = (bytes: Uint8Array) => hex(blake.blake2b(bytes, undefined, 32));

export function paymentCredential(address: string): Credential {
  const { pubKeyHash, scriptHash } = deserializeAddress(address);
  if (pubKeyHash) return { kind: "key", hash: pubKeyHash };
  if (scriptHash) return { kind: "script", hash: scriptHash };
  throw new Error(`No payment credential in ${address}`);
}

/** Trust receipt token name, as `receipt_name` on-chain. */
export function receiptName(sender: Credential, recipient: Credential): string {
  return blake2b224(unhex(sender.hash + recipient.hash));
}

const bool = (value: boolean): Data => (value ? mConStr1([]) : mConStr0([]));
const credentialData = (c: Credential): Data =>
  c.kind === "key" ? mConStr0([c.hash]) : mConStr1([c.hash]);

export function addressData(address: string): Data {
  const parts = deserializeAddress(address);
  const stake: Credential | null = parts.stakeCredentialHash
    ? { kind: "key", hash: parts.stakeCredentialHash }
    : parts.stakeScriptCredentialHash
      ? { kind: "script", hash: parts.stakeScriptCredentialHash }
      : null;
  return mConStr0([
    credentialData(paymentCredential(address)),
    // Option<StakeCredential>: Some(Inline(credential)) | None
    stake ? mConStr0([mConStr0([credentialData(stake)])]) : mConStr1([]),
  ]);
}

export function sendDatumData(d: SendDatum): Data {
  return mConStr0([
    credentialData(paymentCredential(d.senderAddress)),
    addressData(d.senderAddress),
    credentialData(paymentCredential(d.recipientAddress)),
    addressData(d.recipientAddress),
    d.claimOpensAt,
    d.expiresAt,
    bool(d.trusted),
    d.memoHash === null ? mConStr1([]) : mConStr0([d.memoHash]),
    d.sendId,
  ]);
}

/** `UndoSettings { params: UndoParams }` */
export function settingsData(p: UndoParams): Data {
  return mConStr0([
    mConStr0([
      bool(p.pauseNewClaims),
      p.minUntrustedDelayMs,
      p.maxExpiryMs,
      p.minExpiryMs,
      p.feeBps,
      p.feeMinLovelace,
      addressData(p.treasury),
      p.keeperTipLovelace,
    ]),
  ]);
}

// ---- decoding the JSON form returned by `deserializeDatum`

export type Json = {
  constructor?: unknown;
  fields?: Json[];
  int?: number | bigint;
  bytes?: string;
};

function fields(value: Json | undefined, count: number): Json[] {
  if (value?.fields?.length !== count) throw new Error("Unexpected datum shape");
  return value.fields;
}

/** Every JS object inherits `constructor`, so check its type, not presence. */
export function constrIndex(value: Json | undefined): number {
  const index = value?.constructor;
  if (typeof index !== "number" && typeof index !== "bigint") {
    throw new Error("Unexpected datum shape");
  }
  return Number(index);
}

function int(value: Json | undefined): number {
  if (value?.int === undefined) throw new Error("Unexpected datum shape");
  return Number(value.int);
}

function bytes(value: Json | undefined): string {
  if (value?.bytes === undefined) throw new Error("Unexpected datum shape");
  return value.bytes;
}

function readCredential(value: Json | undefined): Credential {
  return {
    kind: constrIndex(value) === 0 ? "key" : "script",
    hash: bytes(fields(value, 1)[0]),
  };
}

function readAddress(value: Json | undefined, networkId: number): string {
  const [payment, stake] = fields(value, 2);
  const credential = readCredential(payment);
  let stakeHash: string | undefined;
  let stakeIsScript = false;
  if (constrIndex(stake) === 0) {
    const inline = readCredential(fields(fields(stake, 1)[0], 1)[0]);
    stakeHash = inline.hash;
    stakeIsScript = inline.kind === "script";
  }
  const object =
    credential.kind === "key"
      ? pubKeyAddress(credential.hash, stakeHash, stakeIsScript)
      : scriptAddress(credential.hash, stakeHash, stakeIsScript);
  return serializeAddressObj(object, networkId);
}

export function readSendDatum(json: Json, networkId: number): SendDatum {
  const [, sender, , recipient, opens, expires, trusted, memo, sendId] = fields(json, 9);
  return {
    senderAddress: readAddress(sender, networkId),
    recipientAddress: readAddress(recipient, networkId),
    claimOpensAt: int(opens),
    expiresAt: int(expires),
    trusted: constrIndex(trusted) === 1,
    memoHash: constrIndex(memo) === 0 ? bytes(fields(memo, 1)[0]) : null,
    sendId: bytes(sendId),
  };
}

export function readSettings(json: Json, networkId: number): UndoParams {
  const [pause, minDelay, maxExpiry, minExpiry, feeBps, feeMin, treasury, tip] = fields(
    fields(json, 1)[0],
    8,
  );
  return {
    pauseNewClaims: constrIndex(pause) === 1,
    minUntrustedDelayMs: int(minDelay),
    maxExpiryMs: int(maxExpiry),
    minExpiryMs: int(minExpiry),
    feeBps: int(feeBps),
    feeMinLovelace: int(feeMin),
    treasury: readAddress(treasury, networkId),
    keeperTipLovelace: int(tip),
  };
}
