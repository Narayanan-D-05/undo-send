import {
  applyParamsToScript,
  type BuiltTx,
  type Data,
  deserializeDatum,
  guard,
  mConStr0,
  mConStr1,
  mConStr2,
  mint,
  networkConfig,
  type NetworkInput,
  output,
  referenceInput,
  resolveScriptHash,
  serializePlutusScript,
  spend,
  stringToHex,
  TxBuilder,
  type TxWallet,
  type UTxO,
  validity,
} from "@meshsdk/core";

import { authorizationParts } from "@contracts-library/meshjs";

import { bundledBlueprint } from "./blueprint.generated.js";
import {
  blake2b256,
  type Json,
  paymentCredential,
  readSendDatum,
  receiptName,
  type SendDatum,
  sendDatumData,
  type UndoParams,
  unhex,
} from "./data.js";
import {
  chainTime,
  CLOCK_SLACK_MS,
  type Provider,
  ProtocolSettings,
  type SettingsDeployment,
} from "./settings.js";

// The SDK: every user action of the protocol as one call that builds, signs and
// submits a transaction. No Node-only dependencies, so a frontend can use it
// with a browser wallet.

export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** `unit` is "lovelace" or policy id + hex asset name. */
export type Asset = { unit: string; quantity: bigint };

export type PendingSend = SendDatum & {
  utxo: UTxO;
  /** "txhash#index" */
  ref: string;
  /** Locked value without the protocol's send tag. */
  assets: Asset[];
};

export type SendRequest = {
  /** Recipient bech32 address. */
  to: string;
  assets: Asset[];
  /** Default 7 days. */
  expiresInMs?: number;
  /** Cancel window. Default: 0 if trusted, else the Settings floor. */
  delayMs?: number;
  memo?: string;
  /** Default: whether the sender holds a trust receipt for the recipient. */
  trusted?: boolean;
  /** Allow a recipient whose payment credential is a script. */
  allowScriptRecipient?: boolean;
  /** `unchecked` only: claim in the datum to be another sender (an attack). */
  forgedSender?: string;
};

export const MAX_FEE_BPS = 100;
export const MAX_FEE_MIN_LOVELACE = 2_000_000n;
export const MAX_KEEPER_TIP = 1_000_000n;
/** Covers the min-ADA of a send UTxO with its datum. */
export const MIN_SEND_LOVELACE = 2_500_000n;
/** Kept back from a refund so the returned output stays above min-ADA. */
const RETURN_FLOOR_LOVELACE = 1_200_000n;
const VALIDITY_MS = 180_000;
const WEEK_MS = 7 * 24 * 3_600_000;
/** Execution units declared when local evaluation is off (see `unchecked`). */
const UNCHECKED_UNITS = { mem: 4_000_000, steps: 1_500_000_000 };

const seconds = (ms: number) => Math.floor(ms / 1000) * 1000;
const min = (...values: bigint[]) => values.reduce((a, b) => (b < a ? b : a));
const max = (...values: bigint[]) => values.reduce((a, b) => (b > a ? b : a));

export function toValue(assets: Asset[]): Record<string, bigint> {
  const value: Record<string, bigint> = {};
  for (const { unit, quantity } of assets) {
    if (quantity !== 0n) value[unit] = (value[unit] ?? 0n) + quantity;
  }
  return value;
}

/** The claim fee, computed exactly as `fee_value` on-chain. */
export function claimFee(
  assets: Asset[],
  params: Pick<UndoParams, "feeBps" | "feeMinLovelace">,
): Asset[] {
  const bps = BigInt(Math.min(Math.max(params.feeBps, 0), MAX_FEE_BPS));
  const tokens = assets.filter((a) => a.unit !== "lovelace");
  if (tokens.length === 0) {
    const amount = assets.find((a) => a.unit === "lovelace")?.quantity ?? 0n;
    const floor = max(0n, min(BigInt(params.feeMinLovelace), MAX_FEE_MIN_LOVELACE));
    const fee = min(amount, max(floor, (amount * bps + 9999n) / 10000n));
    return fee > 0n ? [{ unit: "lovelace", quantity: fee }] : [];
  }
  return tokens
    .map((a) => ({ unit: a.unit, quantity: (a.quantity * bps) / 10000n }))
    .filter((a) => a.quantity > 0n);
}

function subtract(assets: Asset[], taken: Asset[]): Asset[] {
  return assets.map((a) => ({
    unit: a.unit,
    quantity: a.quantity - (taken.find((t) => t.unit === a.unit)?.quantity ?? 0n),
  }));
}

export type UndoSendInput = {
  /** Share one provider object with the wallets: it clears its cache on submit. */
  provider: Provider;
  network: NetworkInput;
  deployment: SettingsDeployment;
  /**
   * For adversarial testing only: skip the local script evaluation and the
   * client-side checks, so an invalid transaction reaches the node, which must
   * reject it. A node rejects a failing script without taking collateral.
   */
  unchecked?: boolean;
};

export class UndoSend {
  readonly settings: ProtocolSettings;
  readonly networkId: number;
  readonly script: { code: string; version: "V3" };
  readonly policyId: string;
  readonly address: string;
  private readonly tagUnit: string;

  constructor(private readonly input: UndoSendInput) {
    this.settings = new ProtocolSettings(input, input.deployment);
    this.networkId = networkConfig(input.network).networkId;
    const validator = (bundledBlueprint as Blueprint | null)?.validators.find((v) =>
      v.title.endsWith(".undo_send.spend"),
    );
    if (!validator) throw new Error("No blueprint bundled: build on-chain first");
    this.script = {
      code: applyParamsToScript(validator.compiledCode, [
        this.settings.ref.policyId,
        this.settings.ref.tokenName,
      ]),
      version: "V3",
    };
    this.policyId = resolveScriptHash(this.script.code, "V3");
    this.address = serializePlutusScript(this.script, undefined, this.networkId).address;
    this.tagUnit = this.policyId + stringToHex("send");
  }

  /** The same client with `unchecked` switched on. */
  unsafe(): UndoSend {
    return new UndoSend({ ...this.input, unchecked: true });
  }

  private get provider() {
    return this.input.provider;
  }

  private builder() {
    return new TxBuilder({
      network: this.input.network,
      provider: this.provider,
      ...(this.input.unchecked ? { evaluator: null } : {}),
    });
  }

  private redeemer(data: any) {
    return this.input.unchecked ? { data, exUnits: UNCHECKED_UNITS } : { data };
  }

  /**
   * Build, sign and submit. `retries` is only for settling a send: a second
   * build spends the same script UTxO, so at most one of them can land.
   */
  private async submit(parts: any[], wallet: TxWallet, retries = 0): Promise<BuiltTx> {
    const built = await this.builder().build(parts, { payer: wallet });
    await built.sign();
    try {
      await built.submit();
    } catch (err) {
      const reason = rootReason(err);
      if (retries > 0 && /OutsideValidityInterval|BadInputsUTxO/.test(reason)) {
        await new Promise((r) => setTimeout(r, 30_000));
        return this.submit(parts, wallet, retries - 1);
      }
      throw new Error(`The transaction was refused: ${reason}`, { cause: err });
    }
    return built;
  }

  private async who(wallet: TxWallet) {
    const { utxos, changeAddress } = await this.builder().readPayer(wallet);
    return { utxos, address: changeAddress, keyHash: paymentCredential(changeAddress).hash };
  }

  // ---- reading

  /** Every send locked by the protocol that carries its sender-authorized tag. */
  async pending(): Promise<PendingSend[]> {
    const utxos = await this.provider.fetchAddressUTxOs(this.address);
    const sends: PendingSend[] = [];
    for (const utxo of utxos) {
      const amount = utxo.output.amount.map((a) => ({
        unit: a.unit,
        quantity: BigInt(a.quantity),
      }));
      // Without the tag the datum's sender is unproven: ignore it.
      if (!utxo.output.plutusData || !amount.some((a) => a.unit === this.tagUnit)) continue;
      try {
        const datum = readSendDatum(
          deserializeDatum<Json>(utxo.output.plutusData),
          this.networkId,
        );
        sends.push({
          ...datum,
          utxo,
          ref: `${utxo.input.txHash}#${utxo.input.outputIndex}`,
          assets: amount.filter((a) => a.unit !== this.tagUnit),
        });
      } catch {
        // Not a send datum.
      }
    }
    return sends;
  }

  async listInbox(address: string): Promise<PendingSend[]> {
    const mine = paymentCredential(address).hash;
    return (await this.pending()).filter(
      (s) => paymentCredential(s.recipientAddress).hash === mine,
    );
  }

  async listOutbox(address: string): Promise<PendingSend[]> {
    const mine = paymentCredential(address).hash;
    return (await this.pending()).filter(
      (s) => paymentCredential(s.senderAddress).hash === mine,
    );
  }

  // ---- trust

  private receiptUnit(sender: string, recipient: string) {
    return this.policyId + receiptName(paymentCredential(sender), paymentCredential(recipient));
  }

  private async receiptUtxo(sender: string, recipient: string): Promise<UTxO | undefined> {
    const unit = this.receiptUnit(sender, recipient);
    // Filtered here: an indexer's by-asset query can lag its address listing,
    // and would point at a receipt that has since moved or been burned.
    const utxos = await this.provider.fetchAddressUTxOs(sender);
    return utxos.find((u) => u.output.amount.some((a) => a.unit === unit));
  }

  async isTrusted(sender: string, recipient: string): Promise<boolean> {
    return (await this.receiptUtxo(sender, recipient)) !== undefined;
  }

  /** Burn the wallet's receipts for `recipient`. */
  async revokeTrust(wallet: TxWallet, recipient: string): Promise<string> {
    const { address, utxos } = await this.who(wallet);
    const unit = this.receiptUnit(address, recipient);
    const held = utxos.reduce((sum, u) => sum + (u.value[unit] ?? 0n), 0n);
    if (held === 0n) throw new Error("No trust receipt for this recipient");
    const built = await this.submit(
      [
        mint.plutus({
          script: this.script,
          redeemer: this.redeemer(mConStr1([])),
          assets: { [unit.slice(56)]: -held },
        }),
      ],
      wallet,
    );
    return built.txHash;
  }

  // ---- send

  async send(wallet: TxWallet, request: SendRequest) {
    const { txHash, sendIds } = await this.batchSend(wallet, [request]);
    return { txHash, sendId: sendIds[0]! };
  }

  /** Several sends in one transaction (payroll). Each settles on its own. */
  async batchSend(wallet: TxWallet, requests: SendRequest[]) {
    if (requests.length === 0) throw new Error("Nothing to send");
    const { utxos, address: sender, keyHash } = await this.who(wallet);
    const { params } = await this.settings.fetch();
    const seed = utxos[0];
    if (!seed) throw new Error("The wallet has no UTxOs");
    // Never before the chain's clock, never shortening the window either.
    const tip = await chainTime(this.provider);
    const now = seconds(Math.max(tip, Date.now()));

    const outputs = [];
    const sendIds: string[] = [];
    for (const [index, request] of requests.entries()) {
      const recipient = paymentCredential(request.to);
      if (recipient.kind === "script" && !request.allowScriptRecipient) {
        throw new Error("The recipient is a script address: set allowScriptRecipient");
      }
      // Looked up once, so the choice and the check cannot disagree.
      const receipt = await this.isTrusted(sender, request.to);
      const trusted = request.trusted ?? receipt;
      const expiresInMs = request.expiresInMs ?? WEEK_MS;
      const delayMs = request.delayMs ?? (trusted ? 0 : params.minUntrustedDelayMs);
      const value = toValue(request.assets);
      const hasTokens = Object.keys(value).some((unit) => unit !== "lovelace");
      if (hasTokens) value.lovelace = max(value.lovelace ?? 0n, MIN_SEND_LOVELACE);

      if (!this.input.unchecked) {
        if (expiresInMs < params.minExpiryMs || expiresInMs > params.maxExpiryMs) {
          throw new Error(
            `Expiry must be between ${params.minExpiryMs} and ${params.maxExpiryMs} ms`,
          );
        }
        if (!trusted && delayMs < params.minUntrustedDelayMs) {
          throw new Error(
            `A first-time recipient needs a delay of at least ${params.minUntrustedDelayMs} ms`,
          );
        }
        if (delayMs >= expiresInMs) throw new Error("The send would expire before it opens");
        if (trusted && !receipt) {
          throw new Error("No trust receipt for this recipient");
        }
        if ((value.lovelace ?? 0n) < MIN_SEND_LOVELACE) {
          throw new Error(`Send at least ${MIN_SEND_LOVELACE} lovelace`);
        }
      }

      const sendId = blake2b256(
        unhex(seed.txHash + u32(seed.outputIndex) + u32(index)),
      );
      const datum: SendDatum = {
        senderAddress: (this.input.unchecked && request.forgedSender) || sender,
        recipientAddress: request.to,
        // A zero delay opens at the chain's last block, so it is claimable at once.
        claimOpensAt: delayMs === 0 ? tip : now + seconds(delayMs),
        expiresAt: now + seconds(expiresInMs),
        trusted,
        memoHash: request.memo ? blake2b256(Buffer.from(request.memo, "utf-8")) : null,
        sendId,
      };
      sendIds.push(sendId);
      outputs.push(
        output({
          address: this.address,
          value: { ...value, [this.tagUnit]: 1n },
          datum: { type: "inline", data: sendDatumData(datum) },
        }),
      );
    }

    const built = await this.submit(
      [
        spend.pubKey({ utxo: seed }),
        guard.pubKey({ keyHash }),
        mint.plutus({
          script: this.script,
          redeemer: this.redeemer(mConStr0([])),
          assets: { [stringToHex("send")]: BigInt(requests.length) },
        }),
        ...outputs,
      ],
      wallet,
    );
    return { txHash: built.txHash, sendIds };
  }

  // ---- settle

  private spendPart(send: PendingSend, constr: (outIx: number) => any) {
    return spend.plutus({
      utxo: send.utxo,
      script: this.script,
      redeemer: this.redeemer((tx: { output(label: string): number }) =>
        constr(tx.output("payee")),
      ),
    });
  }

  private payee(send: PendingSend, address: string, assets: Asset[]) {
    return output({
      label: "payee",
      address,
      value: toValue(assets),
      datum: { type: "inline", data: send.sendId },
    });
  }

  private settle(extraAssets: Record<string, bigint> = {}) {
    return mint.plutus({
      script: this.script,
      redeemer: this.redeemer(mConStr1([])),
      assets: { [stringToHex("send")]: -1n, ...extraAssets },
    });
  }

  /**
   * The recipient takes the funds. For an untrusted send the claimer also
   * returns a trust receipt to the sender (the claimer pays its min-ADA).
   */
  async claim(
    send: PendingSend,
    wallet: TxWallet,
    options: {
      receipt?: boolean;
      /** For a script recipient: how to run the script that approves. */
      authorizer?: { scriptCbor: string; redeemer?: Data };
    } = {},
  ): Promise<string> {
    const { keyHash } = await this.who(wallet);
    const settings = await this.settings.fetch();
    const tip = await chainTime(this.provider);
    if (!this.input.unchecked) {
      if (settings.params.pauseNewClaims) throw new Error("Claims are paused");
      if (tip <= send.claimOpensAt) {
        throw new Error(`Claim opens at ${new Date(send.claimOpensAt).toISOString()}`);
      }
      if (tip >= send.expiresAt) throw new Error("The send has expired");
      if (!options.authorizer && paymentCredential(send.recipientAddress).kind === "script") {
        throw new Error("A script recipient needs an authorizer to claim");
      }
    }
    // Inside the window, start in the past but never before it opens. Outside
    // it (only reachable unchecked), start now so that the script is what fails.
    const open = tip > send.claimOpensAt && tip < send.expiresAt;
    const from = open ? Math.max(send.claimOpensAt + 1000, tip - CLOCK_SLACK_MS) : tip;

    // A script recipient approves by running: a withdraw-0 from its account.
    const approval = options.authorizer
      ? authorizationParts(
          { kind: "script", hash: paymentCredential(send.recipientAddress).hash },
          options.authorizer,
        )
      : [];
    const fee = claimFee(send.assets, settings.params);
    const parts: any[] = [
      ...approval,
      this.spendPart(send, (ix) => mConStr0([ix])),
      referenceInput({ utxo: settings.utxo }),
      guard.pubKey({ keyHash }),
      validity({
        from,
        until: open ? Math.min(send.expiresAt, tip + VALIDITY_MS) : tip + VALIDITY_MS,
      }),
      this.payee(send, send.recipientAddress, subtract(send.assets, fee)),
    ];

    if (fee.length > 0) {
      const value = toValue(fee);
      // A fee below min-ADA is topped up by the claimer.
      if (value.lovelace !== undefined) {
        value.lovelace = max(value.lovelace, RETURN_FLOOR_LOVELACE);
      }
      parts.push(
        output({
          address: settings.params.treasury,
          value,
          datum: { type: "inline", data: send.sendId },
        }),
      );
    }

    const receipts: Record<string, bigint> = {};
    if (send.trusted) {
      const receipt = await this.receiptUtxo(send.senderAddress, send.recipientAddress);
      if (receipt) parts.push(referenceInput({ utxo: receipt }));
      else if (!this.input.unchecked) throw new Error("The sender's trust receipt is gone");
    } else if (
      (options.receipt ?? true) &&
      paymentCredential(send.senderAddress).kind === "key" &&
      !(await this.isTrusted(send.senderAddress, send.recipientAddress))
    ) {
      const unit = this.receiptUnit(send.senderAddress, send.recipientAddress);
      receipts[unit.slice(56)] = 1n;
      parts.push(output({ address: send.senderAddress, value: { [unit]: 1n } }));
    }
    parts.push(this.settle(receipts));

    return (await this.submit(parts, wallet, 1)).txHash;
  }

  /** The sender takes the funds back, at any time, even while paused. */
  async cancel(send: PendingSend, wallet: TxWallet): Promise<string> {
    const { keyHash } = await this.who(wallet);
    return (
      await this.submit(
        [
          this.spendPart(send, (ix) => mConStr1([ix])),
          guard.pubKey({ keyHash }),
          this.payee(send, send.senderAddress, send.assets),
          this.settle(),
        ],
        wallet,
        1,
      )
    ).txHash;
  }

  /** Lovelace a refund may keep from this send. */
  keeperTip(send: PendingSend, params: UndoParams): bigint {
    const locked = send.assets.find((a) => a.unit === "lovelace")?.quantity ?? 0n;
    return max(
      0n,
      min(BigInt(params.keeperTipLovelace), MAX_KEEPER_TIP, locked - RETURN_FLOOR_LOVELACE),
    );
  }

  /** After expiry anyone may return the funds to the sender. */
  async refund(
    send: PendingSend,
    payer: TxWallet,
    options: { tip?: bigint } = {},
  ): Promise<string> {
    const settings = await this.settings.fetch();
    const now = await chainTime(this.provider);
    if (!this.input.unchecked && now <= send.expiresAt) {
      throw new Error(`Refund opens after ${new Date(send.expiresAt).toISOString()}`);
    }
    const from =
      now > send.expiresAt ? Math.max(send.expiresAt + 1000, now - CLOCK_SLACK_MS) : now;
    const tip = options.tip ?? this.keeperTip(send, settings.params);
    return (
      await this.submit(
        [
          this.spendPart(send, (ix) => mConStr2([ix])),
          referenceInput({ utxo: settings.utxo }),
          validity({ from, until: now + VALIDITY_MS }),
          this.payee(
            send,
            send.senderAddress,
            subtract(send.assets, [{ unit: "lovelace", quantity: tip }]),
          ),
          this.settle(),
        ],
        payer,
        1,
      )
    ).txHash;
  }
}

/** The message at the bottom of an error's cause chain: the node's own. */
export function rootReason(err: unknown): string {
  let root = err as { cause?: unknown; message?: string };
  while (root?.cause) root = root.cause as typeof root;
  return String(root?.message ?? JSON.stringify(root)).slice(0, 800);
}

const u32 = (n: number) => n.toString(16).padStart(8, "0");
