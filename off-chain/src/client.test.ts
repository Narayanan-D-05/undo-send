import { type Data, deserializeDatum, serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";

import { agentReceiver } from "./agent.js";
import { claimFee, type PendingSend, UndoSend } from "./client.js";
import { diffSends } from "./notify.js";
import {
  type Json,
  paymentCredential,
  readSendDatum,
  readSettings,
  receiptName,
  type SendDatum,
  sendDatumData,
  settingsData,
  type UndoParams,
} from "./data.js";

// Pure logic only: encoding, script derivation and fee arithmetic. Every
// transaction is exercised on Preprod by e2e.integration.test.ts.

// A base address (payment + stake key) and two enterprise addresses.
const BASE =
  "addr_test1qqtujqe9amsh8u3962usuz3rz8hjr5mnz8zefnwwny6fx6r2g58wypxyju07j5hwxn89he2ttxy68hxkj8wy8gf266sq29vy7j";
const OTHER =
  "addr_test1qp3nvt9u63fwhkktlpdv8aq5g7gudgqlpea08edd0hhnxfavwsmc7axdd4f7hjrdy64dc5mu0xkmuan3ye857kd44t8q9mqg9c";
const KEYLESS = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";

/** Round-trip Mesh data through CBOR, as the chain does. */
const throughCbor = (data: Data): Json => deserializeDatum<Json>(serializeData(data));

const datum: SendDatum = {
  senderAddress: BASE,
  recipientAddress: KEYLESS,
  claimOpensAt: 1_800_000_000_000,
  expiresAt: 1_800_000_900_000,
  trusted: true,
  memoHash: "ab".repeat(32),
  sendId: "cd".repeat(32),
};

const params: UndoParams = {
  pauseNewClaims: false,
  minUntrustedDelayMs: 600_000,
  maxExpiryMs: 2_592_000_000,
  minExpiryMs: 3_600_000,
  feeBps: 10,
  feeMinLovelace: 0,
  treasury: OTHER,
  keeperTipLovelace: 200_000,
};

describe("data encoding", () => {
  it("round-trips a send datum", () => {
    expect(readSendDatum(throughCbor(sendDatumData(datum)), 0)).toEqual(datum);
    const bare = { ...datum, trusted: false, memoHash: null };
    expect(readSendDatum(throughCbor(sendDatumData(bare)), 0)).toEqual(bare);
  });

  it("round-trips the settings", () => {
    expect(readSettings(throughCbor(settingsData(params)), 0)).toEqual(params);
    const paused = { ...params, pauseNewClaims: true };
    expect(readSettings(throughCbor(settingsData(paused)), 0)).toEqual(paused);
  });

  it("names a receipt by the ordered sender and recipient", () => {
    const a = paymentCredential(BASE);
    const b = paymentCredential(OTHER);
    expect(receiptName(a, b)).toMatch(/^[0-9a-f]{56}$/);
    expect(receiptName(a, b)).not.toBe(receiptName(b, a));
  });
});

describe("claimFee", () => {
  const ada = (quantity: bigint) => [{ unit: "lovelace", quantity }];

  it("rounds ADA up and caps the rate and the floor", () => {
    expect(claimFee(ada(10_000_001n), params)).toEqual(ada(10_001n));
    expect(claimFee(ada(100_000_000n), { feeBps: 10_000, feeMinLovelace: 0 })).toEqual(
      ada(1_000_000n),
    );
    expect(claimFee(ada(100_000_000n), { feeBps: 10, feeMinLovelace: 10 ** 9 })).toEqual(
      ada(2_000_000n),
    );
    expect(claimFee(ada(5_000_000n), { feeBps: 0, feeMinLovelace: 0 })).toEqual([]);
  });

  it("takes tokens rounded down and never an NFT", () => {
    const unit = "ee".repeat(28) + "00";
    const locked = (quantity: bigint) => [...ada(2_500_000n), { unit, quantity }];
    expect(claimFee(locked(10_000n), params)).toEqual([{ unit, quantity: 10n }]);
    expect(claimFee(locked(1n), params)).toEqual([]);
  });
});

describe("script derivation", () => {
  const client = (outputIndex: number) =>
    new UndoSend({
      provider: undefined as never,
      network: "preprod",
      deployment: {
        seedUtxo: { txHash: "0".repeat(64), outputIndex },
        authKeyHash: "0".repeat(56),
        applyDelay: 0,
      },
    });

  it("binds the address and policy id to the Settings instance", () => {
    const a = client(0);
    expect(a.address.startsWith("addr_test1w")).toBe(true);
    expect(paymentCredential(a.address)).toEqual({ kind: "script", hash: a.policyId });
    expect(client(1).policyId).not.toBe(a.policyId);
  });
});

describe("deployed instance", () => {
  it("still derives the address published in the README", () => {
    const deployment = JSON.parse(readFileSync("deployment.preprod.json", "utf-8"));
    const client = new UndoSend({ provider: undefined as never, network: "preprod", deployment });
    expect(client.address).toBe(
      "addr_test1wzdmy453xsczxf6kxdwlx26ss7p3jjnnuqtz3shlhv5ww6srpvgt9",
    );
  });
});

describe("agent wallet", () => {
  it("is a different script per operator", () => {
    const a = agentReceiver("aa".repeat(28));
    expect(a.address.startsWith("addr_test1w")).toBe(true);
    expect(a.rewardAddress.startsWith("stake_test1")).toBe(true);
    expect(agentReceiver("bb".repeat(28)).hash).not.toBe(a.hash);
  });
});

describe("diffSends", () => {
  const send = {
    ...datum,
    ref: "aa#0",
    assets: [{ unit: "lovelace", quantity: 5_000_000n }],
  } as unknown as PendingSend;
  const types = (r: ReturnType<typeof diffSends>) => r.events.map((e) => e.type);

  it("announces each stage once, then the settlement", () => {
    const created = diffSends({}, [send], datum.claimOpensAt - 1);
    expect(types(created)).toEqual(["created"]);
    const open = diffSends(created.state, [send], datum.claimOpensAt + 1);
    expect(types(open)).toEqual(["claim_open"]);
    expect(types(diffSends(open.state, [send], datum.claimOpensAt + 2))).toEqual([]);
    const expired = diffSends(open.state, [send], datum.expiresAt);
    expect(types(expired)).toEqual(["expired"]);
    expect(types(diffSends(expired.state, [], datum.expiresAt + 1))).toEqual(["settled"]);
  });

  it("ignores sends that do not involve the watched address", () => {
    expect(types(diffSends({}, [send], 0, OTHER))).toEqual([]);
    expect(types(diffSends({}, [send], 0, BASE))).toEqual(["created"]);
  });
});
