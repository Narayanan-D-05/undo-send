import { execSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  type BuiltTx,
  ForgeScript,
  guard,
  MeshWallet,
  mint,
  type NetworkInput,
  output,
  resolveScriptHash,
  stringToHex,
  TxBuilder,
  YaciProvider,
} from "@meshsdk/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Agent, agentReceiver, registerAgent, sweepAgent } from "./agent.js";
import { claimFee, type PendingSend, type SendRequest, UndoSend } from "./client.js";
import { paymentCredential, type UndoParams } from "./data.js";
import { keeperPass } from "./keeper.js";
import {
  createProvider,
  createWallet,
  isDevnet,
  loadDeployment,
  resolveNetwork,
  type Role,
  ROLES,
  saveDeployment,
  waitForTx,
  waitUntil,
} from "./node.js";
import { notifyPass, type NotifyEvent, type NotifyState, webhook } from "./notify.js";
import { chainTime, launchSettings, settingsRefFor } from "./settings.js";

// End to end with real transactions: on the public Preprod testnet (`just e2e`)
// or on a local Yaci devnet (`just test`). Attacks are built without local
// evaluation and submitted, so the rejection asserted here is the node's own.
//
// The Settings instance used here has short time floors (see TEST_PARAMS) so a
// run takes minutes; the validator is the same as for a production instance.

const devnet = isDevnet();
const configured = devnet || (process.env.BLOCKFROST_PROJECT_ID ?? "").trim() !== "";

const DEPLOYMENT = "deployment.e2e.json";
const REPORT = devnet ? "e2e-report.devnet.md" : "e2e-report.md";
const ADA = 1_000_000n;
const DELAY = 60_000;
const LONG_DELAY = 600_000;
const HOUR = 3_600_000;
const SHORT_EXPIRY = 180_000;
/** A valid address whose key nobody holds, standing in for a mistyped one. */
const KEYLESS = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";

const TEST_PARAMS: Omit<UndoParams, "treasury"> = {
  pauseNewClaims: false,
  minUntrustedDelayMs: DELAY,
  maxExpiryMs: 30 * 24 * HOUR,
  minExpiryMs: 120_000,
  feeBps: 100,
  feeMinLovelace: 0,
  keeperTipLovelace: 200_000,
};

/** How a node words a transaction whose script did not approve it. */
const SCRIPT_REJECTION =
  /PlutusFailure|ScriptWitnessNotValidating|ValidationTagMismatch|FailedUnexpectedly|ScriptFailure/;

/** An error with its whole cause chain: the node's reason is often nested. */
function describeError(err: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  for (let e: unknown = err; e && !seen.has(e); e = (e as { cause?: unknown }).cause) {
    seen.add(e);
    if (typeof e !== "object") {
      parts.push(String(e));
      break;
    }
    const own = Object.fromEntries(
      Object.getOwnPropertyNames(e)
        .filter((key) => key !== "stack" && key !== "cause")
        .map((key) => [key, (e as Record<string, unknown>)[key]]),
    );
    parts.push(JSON.stringify(own, (_, v) => (typeof v === "bigint" ? `${v}` : v)));
  }
  return parts.join(" <- ");
}

/** The UTxOs of an address, read past any cache. */
async function utxoRefs(address: string): Promise<string[]> {
  return (await createProvider().fetchAddressUTxOs(address))
    .map((u) => `${u.input.txHash}#${u.input.outputIndex}`)
    .sort();
}

const describeIf = configured ? describe : describe.skip;

describeIf(`Undo Send on ${devnet ? "a devnet" : "Preprod"}`, () => {
  const provider = configured ? createProvider() : (undefined as never);
  const wallets = {} as Record<Role, MeshWallet>;
  const address = {} as Record<Role, string>;
  let client: UndoSend;
  let token: string;
  let poisonerBefore: string[];
  let network: NetworkInput;
  let agent: Agent;
  let hooks: Server;
  let hookUrl: string;
  const delivered: NotifyEvent[] = [];
  let notified: NotifyState = {};

  const log = (line: string) => {
    appendFileSync(REPORT, `${line}\n`);
    console.log(line);
  };

  // A devnet transaction is on no explorer, so it gets no link.
  const record = (step: string, txHash: string) =>
    log(`- ${step}: ${devnet ? txHash : `[${txHash}](https://preprod.cardanoscan.io/transaction/${txHash})`}`);

  /** Wait for a submitted tx, then record it. */
  async function confirmed(step: string, txHash: string, by: Role): Promise<string> {
    await waitForTx(provider, txHash, address[by]);
    record(step, txHash);
    return txHash;
  }

  async function sign(step: string, built: BuiltTx, by: Role): Promise<string> {
    await built.sign();
    await built.submit();
    return confirmed(step, built.txHash, by);
  }

  /** As `sign`, for a change to Settings: wait for its address to show it too. */
  async function signSettings(step: string, built: BuiltTx): Promise<void> {
    const txHash = await sign(step, built, "keeper");
    await waitForTx(provider, txHash, client.settings.ref.address);
  }

  async function rejected(attack: string, attempt: () => Promise<unknown>) {
    let failure: string | undefined;
    try {
      const result = await attempt();
      failure = undefined;
      log(`- UNEXPECTEDLY ACCEPTED ${attack}: ${JSON.stringify(result)}`);
    } catch (err) {
      failure = describeError(err);
    }
    expect(failure, `${attack}: the node accepted it`).toBeDefined();
    expect(failure, attack).toMatch(SCRIPT_REJECTION);
    // Running out of the declared units would look like a refusal but is not.
    expect(failure, attack).not.toMatch(/overspent|out of budget|ExUnitsTooBig|budget.{0,20}exceeded/i);
    log(`- rejected by the node: ${attack} (${failure!.match(SCRIPT_REJECTION)![0]})`);
  }

  /** Send, wait for it to be indexed, and return the pending sends created. */
  async function sendAll(
    step: string,
    requests: SendRequest[],
    by: Role = "sender",
    via: UndoSend = client,
  ): Promise<PendingSend[]> {
    const { txHash, sendIds } = await via.batchSend(wallets[by], requests);
    await confirmed(step, txHash, by);
    await waitForTx(provider, txHash, client.address);
    const pending = await client.pending();
    return sendIds.map((id) => {
      const send = pending.find((s) => s.sendId === id && s.utxo.input.txHash === txHash);
      expect(send, "the send is listed with its tag").toBeDefined();
      return send!;
    });
  }

  const sendOne = async (
    step: string,
    request: SendRequest,
    by: Role = "sender",
    via: UndoSend = client,
  ) => (await sendAll(step, [request], by, via))[0]!;

  const ada = (quantity: bigint) => [{ unit: "lovelace", quantity: quantity * ADA }];

  /** Quantity of `unit` paid to `to` by a transaction. */
  async function paidBy(txHash: string, to: string, unit = "lovelace"): Promise<bigint> {
    const outputs = await provider.fetchUTxOs(txHash);
    return outputs
      .filter((u) => u.output.address === to)
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === unit)
      .reduce((sum, a) => sum + BigInt(a.quantity), 0n);
  }

  async function balance(of: string): Promise<bigint> {
    return (await provider.fetchAddressUTxOs(of))
      .flatMap((u) => u.output.amount)
      .filter((a) => a.unit === "lovelace")
      .reduce((sum, a) => sum + BigInt(a.quantity), 0n);
  }

  const builder = () => new TxBuilder({ network, provider });

  /** One notifier pass for the recipient; returns the event types for `ref`. */
  async function announced(ref: string): Promise<string[]> {
    const from = delivered.length;
    notified = await notifyPass(
      client,
      provider,
      notified,
      webhook(hookUrl),
      address.recipient,
    );
    return delivered
      .slice(from)
      .filter((e) => e.ref === ref)
      .map((e) => e.type);
  }

  async function setPaused(paused: boolean): Promise<void> {
    let state = await client.settings.fetch();
    // An interrupted run can leave a proposal behind: apply it first.
    if (state.pending) {
      await waitUntil(provider, state.pending.applyAfter);
      await signSettings("apply a leftover proposal", await client.settings.apply(wallets.keeper));
      state = await client.settings.fetch();
    }
    if (state.params.pauseNewClaims === paused) return;
    const proposal = await client.settings.propose(wallets.keeper, {
      ...state.params,
      pauseNewClaims: paused,
    });
    await signSettings(`propose paused=${paused}`, proposal.built);
    await waitUntil(provider, proposal.applyAfter);
    await signSettings(`apply paused=${paused}`, await client.settings.apply(wallets.keeper));
    expect((await client.settings.fetch()).params.pauseNewClaims).toBe(paused);
  }

  afterAll(() => {
    hooks?.close();
  });

  beforeAll(async () => {
    let commit = "unknown";
    try {
      commit = execSync("git rev-parse --short HEAD").toString().trim();
    } catch {
      // not a git checkout
    }
    writeFileSync(
      REPORT,
      `# ${devnet ? "Devnet" : "Preprod"} end-to-end run, ${new Date().toISOString()}, commit ${commit}\n\n`,
    );
    network = await resolveNetwork(provider);
    for (const role of ROLES) {
      if (devnet) {
        // Throwaway wallets, funded by the devnet faucet: nothing to configure.
        wallets[role] = new MeshWallet({
          networkId: 0,
          fetcher: provider as YaciProvider,
          submitter: provider,
          key: { type: "mnemonic", words: [MeshWallet.brew()].flat() as string[] },
        });
        await wallets[role].init();
      } else {
        wallets[role] = await createWallet(role, provider);
      }
      address[role] = await wallets[role].getChangeAddress();
    }
    if (devnet) {
      for (const amount of ["10000", "10000", "10"]) {
        await (provider as YaciProvider).addressTopup(address.sender, amount);
      }
      while ((await provider.fetchAddressUTxOs(address.sender)).length < 3) {
        await new Promise((r) => setTimeout(r, 2000));
      }
    }

    // A local webhook receiver, so notifications are really delivered.
    hooks = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk) => (body += chunk));
      request.on("end", () => {
        delivered.push(JSON.parse(body) as NotifyEvent);
        response.end();
      });
    });
    await new Promise<void>((r) => hooks.listen(0, "127.0.0.1", r));
    hookUrl = `http://127.0.0.1:${(hooks.address() as AddressInfo).port}/`;

    // Top the other wallets up from the faucet-funded sender.
    const needy: Role[] = [];
    for (const role of ["recipient", "poisoner", "keeper"] as const) {
      if ((await balance(address[role])) < 60n * ADA) needy.push(role);
    }
    const funds = await balance(address.sender);
    expect(funds, `fund the sender at the faucet: ${address.sender}`).toBeGreaterThan(1_000n * ADA);
    if (needy.length > 0) {
      const built = await builder().build(
        needy.flatMap((role) => [
          output({ address: address[role], value: { lovelace: 100n * ADA } }),
          output({ address: address[role], value: { lovelace: 10n * ADA } }),
        ]),
        { payer: wallets.sender },
      );
      await sign("fund test wallets", built, "sender");
      for (const role of needy) await waitForTx(provider, built.txHash, address[role]);
    }

    // A Settings instance for testing, reused between Preprod runs. A devnet is
    // a new chain every time.
    let deployment = devnet ? null : loadDeployment(DEPLOYMENT);
    if (!deployment) {
      const launch = await launchSettings({
        provider,
        wallet: wallets.keeper,
        network,
        params: { ...TEST_PARAMS, treasury: address.treasury },
      });
      const txHash = await sign("launch test Settings", launch.built, "keeper");
      await waitForTx(provider, txHash, settingsRefFor(launch.deployment, 0).address);
      deployment = launch.deployment;
      if (!devnet) saveDeployment(deployment, DEPLOYMENT);
    }
    client = new UndoSend({ provider, network, deployment });
    agent = agentReceiver(paymentCredential(address.recipient).hash);
    await setPaused(false);

    // Trust left over from an earlier run would skip the first-time delay.
    for (const [name, to] of [
      ["recipient", address.recipient],
      ["poisoner", address.poisoner],
      ["agent", agent.address],
    ] as const) {
      if (await client.isTrusted(address.sender, to)) {
        const txHash = await client.revokeTrust(wallets.sender, to);
        await confirmed(`reset: revoke trust in ${name}`, txHash, "sender");
      }
    }
    // The poisoner only ever attacks, so these must survive the run untouched.
    poisonerBefore = await utxoRefs(address.poisoner);
    log(`\nScript address \`${client.address}\`, policy id \`${client.policyId}\`\n`);
  });

  it("first-time send: claimed after the delay, fee paid, receipt returned", async () => {
    const send = await sendOne("send 150 ADA to a first-time recipient", {
      to: address.recipient,
      assets: ada(150n),
      delayMs: DELAY,
      expiresInMs: HOUR,
      memo: "invoice 42",
    });
    expect(send.trusted).toBe(false);
    expect((await client.listInbox(address.recipient)).map((s) => s.ref)).toContain(send.ref);
    expect((await client.listOutbox(address.sender)).map((s) => s.ref)).toContain(send.ref);
    expect(await announced(send.ref)).toEqual(["created"]);

    await waitUntil(provider, send.claimOpensAt);
    expect(await announced(send.ref)).toEqual(["claim_open"]);
    const claim = await confirmed(
      "recipient claims",
      await client.claim(send, wallets.recipient),
      "recipient",
    );
    expect(await paidBy(claim, address.recipient, "lovelace")).toBeGreaterThanOrEqual(
      148_500_000n,
    );
    expect(await paidBy(claim, address.treasury)).toBe(1_500_000n);
    await waitForTx(provider, claim, address.sender);
    expect(await client.isTrusted(address.sender, address.recipient)).toBe(true);
    // A claim leaves nothing at the script address: wait for the send to go.
    while ((await client.pending()).some((s) => s.ref === send.ref)) {
      await new Promise((r) => setTimeout(r, 5000));
    }
    expect(await announced(send.ref)).toEqual(["settled"]);
    log("- webhook received created, claim_open and settled for that send");
  });

  it("agent wallet: a script recipient claims by withdrawing zero", async () => {
    const registered = await registerAgent(
      { provider, network, wallet: wallets.recipient },
      agent,
    );
    if (registered) await confirmed("register the agent's account", registered, "recipient");

    const send = await sendOne("send 40 ADA to an agent wallet", {
      to: agent.address,
      assets: ada(40n),
      delayMs: DELAY,
      expiresInMs: HOUR,
      allowScriptRecipient: true,
    });
    await waitUntil(provider, send.claimOpensAt);
    await rejected("claim for an agent without its script running", () =>
      client.unsafe().claim(send, wallets.recipient),
    );
    const claim = await confirmed(
      "agent claims by withdraw-0",
      await client.claim(send, wallets.recipient, { authorizer: agent.authorizer }),
      "recipient",
    );
    expect(await paidBy(claim, agent.address)).toBe(39_600_000n);
    await waitForTx(provider, claim, agent.address);

    const sweep = await confirmed(
      "operator moves the funds out of the agent",
      await sweepAgent({ provider, network, wallet: wallets.recipient }),
      "recipient",
    );
    await waitForTx(provider, sweep, address.recipient);
    // The indexer's address listing can trail the confirmed tx.
    await expect
      .poll(() => utxoRefs(agent.address), { timeout: 180_000, interval: 5_000 })
      .toEqual([]);
  });

  it("trusted recipient: instant claim", async () => {
    const send = await sendOne("send 20 ADA to a trusted recipient", {
      to: address.recipient,
      assets: ada(20n),
      expiresInMs: HOUR,
    });
    expect(send.trusted).toBe(true);
    await confirmed(
      "trusted recipient claims at once",
      await client.claim(send, wallets.recipient),
      "recipient",
    );
  });

  it("poisoned address: nobody can claim early, the sender cancels", async () => {
    const send = await sendOne("send 100 ADA to a look-alike address", {
      to: address.poisoner,
      assets: ada(100n),
      delayMs: LONG_DELAY,
      expiresInMs: HOUR,
    });
    const attack = client.unsafe();
    await rejected("poisoner claims before the window opens", () =>
      attack.claim(send, wallets.poisoner),
    );
    await rejected("someone else claims the send", () => attack.claim(send, wallets.recipient));
    await rejected("recipient cancels the sender's send", () =>
      attack.cancel(send, wallets.recipient),
    );
    // Control: the same unchecked path is accepted for the one who may act, so
    // the rejections above are the validator's, not a badly built transaction.
    const cancel = await confirmed(
      "sender cancels and gets 100 ADA back",
      await attack.cancel(send, wallets.sender),
      "sender",
    );
    expect(await paidBy(cancel, address.sender)).toBeGreaterThanOrEqual(100n * ADA);
  });

  it("forged trust: nobody can name another as the sender of a send", async () => {
    await rejected("poisoner creates a send in the victim's name", () =>
      client.unsafe().send(wallets.poisoner, {
        to: address.poisoner,
        assets: ada(5n),
        delayMs: 0,
        expiresInMs: HOUR,
        forgedSender: address.sender,
      }),
    );
  });

  it("lying about trust: the claim needs the sender's receipt", async () => {
    const send = await sendOne(
      "send marked trusted without a receipt",
      { to: address.poisoner, assets: ada(10n), trusted: true, expiresInMs: HOUR },
      "sender",
      client.unsafe(),
    );
    await rejected("claim of a falsely trusted send", () =>
      client.unsafe().claim(send, wallets.poisoner),
    );
    await confirmed("sender cancels it", await client.cancel(send, wallets.sender), "sender");
  });

  it("native token: claimed with the fee taken in the token", async () => {
    const script = ForgeScript.withOneSignature(address.sender);
    token = resolveScriptHash(script) + stringToHex("tUSDM");
    const minted = await builder().build(
      [
        guard.pubKey({ keyHash: paymentCredential(address.sender).hash }),
        mint.native({ script, assets: { [stringToHex("tUSDM")]: 10_000n } }),
        output({ address: address.sender, value: { [token]: 10_000n } }),
      ],
      { payer: wallets.sender },
    );
    await sign("mint a test token", minted, "sender");

    const send = await sendOne("send 10,000 tUSDM", {
      to: address.recipient,
      assets: [{ unit: token, quantity: 10_000n }],
      expiresInMs: HOUR,
    });
    const claim = await confirmed(
      "recipient claims the token",
      await client.claim(send, wallets.recipient),
      "recipient",
    );
    const { params } = await client.settings.fetch();
    expect(claimFee(send.assets, params)).toEqual([{ unit: token, quantity: 100n }]);
    expect(await paidBy(claim, address.recipient, token)).toBe(9_900n);
    expect(await paidBy(claim, address.treasury, token)).toBe(100n);
  });

  it("wrong or dead address: the keeper returns the funds after expiry", async () => {
    const [typo, lapsed] = (await sendAll("batch: a typo address and an unclaimed payment", [
      { to: KEYLESS, assets: ada(50n), delayMs: DELAY, expiresInMs: SHORT_EXPIRY },
      { to: address.poisoner, assets: ada(30n), delayMs: DELAY, expiresInMs: SHORT_EXPIRY },
    ])) as [PendingSend, PendingSend];
    const attack = client.unsafe();
    await rejected("refund before expiry", () => attack.refund(typo, wallets.keeper));

    await waitUntil(provider, Math.max(typo.expiresAt, lapsed.expiresAt));
    await rejected("claim after expiry", () => attack.claim(lapsed, wallets.poisoner));
    await rejected("keeper keeps more than the allowed tip", () =>
      attack.refund(typo, wallets.keeper, { tip: 5n * ADA }),
    );

    const refunded = await keeperPass(
      client,
      provider,
      wallets.keeper,
      async (txHash) => {
        await confirmed("keeper refunds an expired send", txHash, "keeper");
        await waitForTx(provider, txHash, address.sender);
      },
      (ref) => ref === typo.ref || ref === lapsed.ref,
    );
    expect(refunded).toHaveLength(2);
    for (const { ref, txHash } of refunded) {
      const locked = ref === typo.ref ? 50n * ADA : 30n * ADA;
      expect(await paidBy(txHash, address.sender)).toBe(locked - 200_000n);
    }
  });

  it("pause: blocks claims, never cancel", async () => {
    const [open, window] = (await sendAll("batch: two payments before a pause", [
      { to: address.recipient, assets: ada(15n), expiresInMs: HOUR },
      { to: address.poisoner, assets: ada(15n), delayMs: LONG_DELAY, expiresInMs: HOUR },
    ])) as [PendingSend, PendingSend];
    await setPaused(true);
    try {
      await rejected("claim while paused", () => client.unsafe().claim(open, wallets.recipient));
      await confirmed(
        "sender cancels while paused",
        await client.cancel(window, wallets.sender),
        "sender",
      );
    } finally {
      await setPaused(false);
    }
    await confirmed(
      "recipient claims after unpause",
      await client.claim(open, wallets.recipient),
      "recipient",
    );
  });

  it("revoking trust restores the first-time delay", async () => {
    const txHash = await client.revokeTrust(wallets.sender, address.recipient);
    await confirmed("sender revokes trust", txHash, "sender");
    expect(await client.isTrusted(address.sender, address.recipient)).toBe(false);
  });

  it("rejected attacks cost the attacker nothing: no collateral was taken", async () => {
    await waitUntil(provider, (await chainTime(provider)) + 60_000);
    expect(await utxoRefs(address.poisoner)).toEqual(poisonerBefore);
    log("- the poisoner's UTxOs are unchanged after every rejected attack");
  });
});
