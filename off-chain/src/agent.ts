import {
  applyParamsToScript,
  certificate,
  guard,
  type NetworkInput,
  networkConfig,
  resolveScriptHash,
  serializePlutusScript,
  serializeRewardAddress,
  spend,
  TxBuilder,
  type TxWallet,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";
import { type Blueprint, rootReason } from "./client.js";
import { paymentCredential } from "./data.js";
import type { Provider } from "./settings.js";

// The example agent wallet (on-chain/validators/agent_receiver.ak): a script
// recipient that approves a claim by withdrawing zero from its own account.

export type Agent = {
  script: { code: string; version: "V3" };
  hash: string;
  /** Where sends to the agent go, and where claimed funds land. */
  address: string;
  rewardAddress: string;
  /** Pass to `UndoSend.claim` as `authorizer`. */
  authorizer: { scriptCbor: string };
};

/** The agent wallet operated by `ownerKeyHash`. */
export function agentReceiver(ownerKeyHash: string, networkId: 0 | 1 = 0): Agent {
  const validator = (bundledBlueprint as Blueprint | null)?.validators.find((v) =>
    v.title.endsWith(".agent_receiver.withdraw"),
  );
  if (!validator) throw new Error("No blueprint bundled: build on-chain first");
  const code = applyParamsToScript(validator.compiledCode, [ownerKeyHash]);
  const script = { code, version: "V3" as const };
  const hash = resolveScriptHash(code, "V3");
  return {
    script,
    hash,
    address: serializePlutusScript(script, undefined, networkId).address,
    rewardAddress: serializeRewardAddress(hash, true, networkId),
    authorizer: { scriptCbor: code },
  };
}

type Input = { provider: Provider; network: NetworkInput; wallet: TxWallet };

/**
 * Register the agent's stake credential, once, so that it can withdraw. Returns
 * the tx hash, or null if it was registered already.
 */
export async function registerAgent(input: Input, agent: Agent): Promise<string | null> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  try {
    const built = await builder.build(
      [certificate.legacyStakeRegistration({ stake: agent.rewardAddress })],
      { payer: input.wallet },
    );
    await built.sign();
    await built.submit();
    return built.txHash;
  } catch (err) {
    const reason = rootReason(err);
    if (/StakeKeyRegistered|AlreadyRegistered/i.test(reason)) return null;
    throw new Error(`Registering the agent failed: ${reason}`, { cause: err });
  }
}

/** The operator moves everything at the agent's address to their own wallet. */
export async function sweepAgent(input: Input): Promise<string> {
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { changeAddress } = await builder.readPayer(input.wallet);
  const owner = paymentCredential(changeAddress).hash;
  const agent = agentReceiver(owner, networkConfig(input.network).networkId === 1 ? 1 : 0);
  const utxos = await input.provider.fetchAddressUTxOs(agent.address);
  if (utxos.length === 0) throw new Error("The agent holds nothing");
  const built = await builder.build(
    [
      ...utxos.map((utxo) =>
        spend.plutus({ utxo, script: agent.script, redeemer: { data: "" } }),
      ),
      guard.pubKey({ keyHash: owner }),
    ],
    { payer: input.wallet },
  );
  await built.sign();
  await built.submit();
  return built.txHash;
}
