import {
  type BuiltTx,
  deserializeDatum,
  type IFetcher,
  type ISubmitter,
  networkConfig,
  type NetworkInput,
  resolveScriptHash,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsParams,
  settingsScriptAddress,
  settingsTypedScript,
} from "@contracts-library/meshjs";

import {
  constrIndex,
  type Json,
  paymentCredential,
  readSettings,
  settingsData,
  type UndoParams,
} from "./data.js";

// The protocol's Settings instance, driven through @contracts-library/meshjs
// (beta). It holds the UndoParams the validator reads as a reference input.
// Changing them takes two transactions: `propose`, then `apply` once
// `applyDelay` ms have passed.

/**
 * ADA locked with the settings. A proposal keeps the same value while its datum
 * holds both the current and the next params, so the launch must cover that.
 */
const SETTINGS_LOVELACE = 5_000_000n;

/** How long a propose transaction stays valid; apply waits for it to end. */
export const PROPOSE_TTL_MS = 180_000;

export type Provider = IFetcher & ISubmitter;

/**
 * How far behind the latest block a validity window starts. The node that takes
 * a submission can lag the one that reported the block, and refuses a window
 * that has not begun for it.
 */
export const CLOCK_SLACK_MS = 60_000;

/** The chain's "now": the latest block's time (POSIX ms). */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/** Everything needed to re-derive a Settings instance. Public chain data. */
export type SettingsDeployment = {
  seedUtxo: { txHash: string; outputIndex: number };
  /** Payment key hash allowed to propose and apply changes. */
  authKeyHash: string;
  /** Minimum ms between a proposal's validity window and its apply. */
  applyDelay: number;
};

export function settingsParams(deployment: SettingsDeployment): SettingsParams {
  const auth = { kind: "key", hash: deployment.authKeyHash } as const;
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

export function settingsRefFor(deployment: SettingsDeployment, networkId: number) {
  const script = settingsTypedScript(settingsParams(deployment));
  return {
    script,
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

export type SettingsState = {
  params: UndoParams;
  /** `applyAfter` of a pending proposal, if any. */
  pending: { params: UndoParams; applyAfter: number } | null;
};

export function decodeSettings(datumCbor: string, networkId: number): SettingsState {
  const [current, next, nextApply] = deserializeDatum<Json>(datumCbor).fields ?? [];
  const value = (option: Json | undefined) =>
    constrIndex(option) === 0 ? option!.fields![0]! : null;
  const nextValue = value(next);
  const applyAt = value(nextApply);
  return {
    params: readSettings(current!, networkId),
    pending:
      nextValue && applyAt?.int !== undefined
        ? { params: readSettings(nextValue, networkId), applyAfter: Number(applyAt.int) }
        : null,
  };
}

export type SettingsInput = {
  provider: Provider;
  wallet: TxWallet;
  network: NetworkInput;
};

/**
 * Build (unsigned) the transaction launching a new Settings instance owned by
 * the wallet's key, and return the deployment to persist once submitted.
 */
export async function launchSettings(
  input: SettingsInput & { params: UndoParams; applyDelay?: number },
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos[0];
  if (seed === undefined) throw new Error("No UTxOs found in wallet");

  const authKeyHash = paymentCredential(changeAddress).hash;
  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash,
    applyDelay: input.applyDelay ?? 0,
  };
  const { script } = settingsRefFor(deployment, 0);
  const parts = launchParts({
    script,
    seedUtxo: toMeshUtxo(seed),
    datum: { current: settingsData(input.params), next: null, nextApply: null },
    applyAuth: { kind: "key", hash: authKeyHash },
    minUtxoLovelace: SETTINGS_LOVELACE,
    networkId: networkConfig(input.network).networkId === 1 ? 1 : 0,
  });
  return { built: await builder.build(parts, { payer: input.wallet }), deployment };
}

/** A launched Settings instance: read it, propose a change, apply it. */
export class ProtocolSettings {
  readonly ref: ReturnType<typeof settingsRefFor>;
  private readonly networkId: number;

  constructor(
    private readonly input: { provider: Provider; network: NetworkInput },
    private readonly deployment: SettingsDeployment,
  ) {
    this.networkId = networkConfig(input.network).networkId;
    this.ref = settingsRefFor(deployment, this.networkId);
  }

  private builder() {
    return new TxBuilder({ network: this.input.network, provider: this.input.provider });
  }

  async fetch(): Promise<SettingsState & { utxo: UTxO }> {
    // Filtered here: an indexer's by-asset query can lag its address listing.
    const unit = this.ref.policyId + this.ref.tokenName;
    const utxos = await this.input.provider.fetchAddressUTxOs(this.ref.address);
    const utxo = utxos.find(
      (u) => u.output.plutusData !== undefined && u.output.amount.some((a) => a.unit === unit),
    );
    if (!utxo) throw new Error(`Settings UTxO not found at ${this.ref.address}`);
    return { utxo, ...decodeSettings(utxo.output.plutusData!, this.networkId) };
  }

  private datum(state: SettingsState) {
    return {
      current: settingsData(state.params),
      next: state.pending ? settingsData(state.pending.params) : null,
      nextApply: state.pending ? state.pending.applyAfter : null,
    };
  }

  async propose(wallet: TxWallet, params: UndoParams) {
    const validFrom = (await chainTime(this.input.provider)) - CLOCK_SLACK_MS;
    const state = await this.fetch();
    const timing = {
      validFrom,
      applyDelay: this.deployment.applyDelay,
      ttlMs: PROPOSE_TTL_MS,
    };
    const parts = proposeParts({
      ...timing,
      script: this.ref.script,
      settingsUtxo: state.utxo,
      datum: this.datum(state),
      newValue: settingsData(params),
      proposeAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    const built = await this.builder().build(parts, { payer: wallet });
    return { built, applyAfter: proposalTiming(timing).nextApply };
  }

  async apply(wallet: TxWallet): Promise<BuiltTx> {
    const tip = await chainTime(this.input.provider);
    const state = await this.fetch();
    const validFrom = Math.max(tip - CLOCK_SLACK_MS, state.pending?.applyAfter ?? 0);
    const parts = applyParts({
      script: this.ref.script,
      settingsUtxo: state.utxo,
      datum: this.datum(state),
      validFrom,
      applyAuth: { kind: "key", hash: this.deployment.authKeyHash },
    });
    return this.builder().build(parts, { payer: wallet });
  }
}
