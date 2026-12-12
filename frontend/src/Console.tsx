import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Slider } from "@astryxdesign/core/Slider";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Lockers } from "@lucasmarkes/hairline/react";
import { MIN_SEND_LOVELACE, paymentCredential, type PendingSend } from "@undo-send/sdk";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import {
  client,
  configured,
  confirm,
  connect,
  installedWallets,
  paid,
  read,
  remember,
  type Session,
} from "./chain.js";
import { countdown, explain, explorer, formatQuantity, formatUnit, lookalikeOf, parseQuantity, short } from "./lib.js";
import { Logo } from "./Logo.js";
import { Rail } from "./Rail.js";
import type { Parcel } from "./scene.js";

type Params = Awaited<ReturnType<typeof client.settings.fetch>>["params"];
type Tab = "send" | "outbox" | "inbox" | "trusted";
type Notice = { status: "info" | "success" | "error"; title: string; detail?: string; tx?: string };
type Run = (title: string, action: (s: Session) => Promise<string>) => Promise<boolean>;

/** A valid Preprod address whose key nobody holds: a mistyped one. */
const KEYLESS = "addr_test1vqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqd9tg5t";
const HOUR = 3_600_000;
const EXPIRIES = [HOUR, 6 * HOUR, 24 * HOUR, 72 * HOUR, 168 * HOUR, 336 * HOUR, 720 * HOUR];
const demo = new URLSearchParams(location.search).has("demo");

const credential = (address: string) => {
  try {
    return address.startsWith("addr_test1") ? paymentCredential(address) : null;
  } catch {
    return null;
  }
};


const claimable = (sends: PendingSend[], now: number) =>
  sends.filter((s) => now > s.claimOpensAt && now < s.expiresAt);

export function Console() {
  const [wallets, setWallets] = useState(installedWallets);
  const [session, setSession] = useState<Session | null>(null);
  const [params, setParams] = useState<Params | null>(null);
  const [sends, setSends] = useState<PendingSend[] | null>(null);
  const [tab, setTab] = useState<Tab>("send");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [now, setNow] = useState(Date.now);
  const [prefill, setPrefill] = useState<{ to: string; at: number } | null>(null);

  const refresh = useCallback(async () => {
    if (!configured) return;
    const [settings, pending] = await Promise.all([client.settings.fetch(), client.pending()]);
    setParams(settings.params);
    setSends(pending);
  }, []);

  useEffect(() => {
    const load = () => refresh().catch(() => {});
    load();
    const poll = setInterval(load, 20_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    // Extensions can inject after the page has loaded.
    const late = setTimeout(() => setWallets(installedWallets()), 800);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      clearTimeout(late);
    };
  }, [refresh]);

  /** Submit, wait for the chain, reload. On refusal, show the node's reason. */
  const run: Run = async (title, action) => {
    if (!session) return false;
    setBusy(true);
    setNotice({ status: "info", title: `${title}: sign in your wallet` });
    try {
      const tx = await action(session);
      setNotice({ status: "info", title: `${title}: waiting for the chain`, tx });
      await confirm(tx);
      await refresh();
      setSession(await read(session.name, session.wallet));
      setNotice({ status: "success", title: `${title}: confirmed`, tx });
      return true;
    } catch (err) {
      setNotice({ status: "error", title: `${title} failed`, detail: explain(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  async function link(key: string) {
    try {
      setSession(await connect(key));
      setNotice(null);
    } catch (err) {
      setNotice({ status: "error", title: "Could not connect", detail: explain(err) });
    }
  }

  const mine = session ? paymentCredential(session.address).hash : null;
  const outbox = (sends ?? []).filter((s) => mine === paymentCredential(s.senderAddress).hash);
  const inbox = (sends ?? []).filter((s) => mine === paymentCredential(s.recipientAddress).hash);
  const shown = session ? [...new Set([...outbox, ...inbox])] : (sends ?? []);
  const parcels: Parcel[] = shown.map((s) => {
    const phase = now > s.expiresAt ? "expired" : now > s.claimOpensAt ? "claimable" : "waiting";
    const progress =
      phase === "waiting"
        ? 1 - (s.claimOpensAt - now) / Math.max(params?.minUntrustedDelayMs ?? 1, 1)
        : (now - s.claimOpensAt) / Math.max(s.expiresAt - s.claimOpensAt, 1);
    return { id: s.ref, phase, progress };
  });

  return (
    <div className="console">
      <header className="bar">
        <a className="brand" href="/">
          <Logo />
          Undo Send
        </a>
        <span className="net">Preprod</span>
        <div className="wallets">
          {session ? (
            <>
              <span className="mono">{short(session.address)}</span>
              <span className="mono">{formatQuantity("lovelace", session.balance.lovelace ?? 0n)} ADA</span>
              <Button label="Disconnect" variant="ghost" size="sm" onClick={() => setSession(null)} />
            </>
          ) : wallets.length === 0 ? (
            <span>No Cardano wallet found. Install Eternl or Lace and set it to Preprod.</span>
          ) : (
            wallets.map((w) => (
              <Button key={w.key} label={`Connect ${w.name}`} variant="primary" size="sm" onClick={() => link(w.key)} />
            ))
          )}
        </div>
      </header>

      {!configured && (
        <Banner status="error" container="section" title="No Preprod project id" description="Put VITE_BLOCKFROST_PROJECT_ID in frontend/.env.local, then restart the dev server." />
      )}

      <main className="desk">
        <section className="panel">
          <SegmentedControl value={tab} onChange={(v) => setTab(v as Tab)} label="View" layout="fill">
            <SegmentedControlItem value="send" label="Send" />
            <SegmentedControlItem value="outbox" label={`Outbox ${outbox.length || ""}`.trim()} />
            <SegmentedControlItem value="inbox" label={`Inbox ${inbox.length || ""}`.trim()} />
            <SegmentedControlItem value="trusted" label="Trusted" />
          </SegmentedControl>

          {notice && (
            <Banner
              status={notice.status}
              title={notice.title}
              description={
                <>
                  {notice.detail}
                  {notice.tx && <a href={explorer(notice.tx)} target="_blank" rel="noreferrer">View {notice.tx.slice(0, 12)}…</a>}
                </>
              }
              isDismissable
              onDismiss={() => setNotice(null)}
            />
          )}

          {!session ? (
            <Empty>Connect a Preprod wallet to send, claim or cancel.</Empty>
          ) : tab === "send" ? (
            <SendForm session={session} params={params} outbox={outbox} busy={busy} run={run} prefill={prefill} />
          ) : tab === "outbox" ? (
            <Rows sends={outbox} now={now} empty="Nothing you sent is waiting." who={(s) => `to ${short(s.recipientAddress)}`} loading={sends === null}>
              {(s) => (
                <>
                  {now > s.expiresAt && (
                    <Button label="Return to me" variant="primary" size="sm" isDisabled={busy} onClick={() => run("Return", (w) => client.refund(s, w.wallet))} />
                  )}
                  <Button label="Cancel" size="sm" isDisabled={busy} onClick={() => run("Cancel", (w) => client.cancel(s, w.wallet))} />
                </>
              )}
            </Rows>
          ) : tab === "inbox" ? (
            <>
              <Rows sends={inbox} now={now} empty="Nothing is waiting for you." who={(s) => `from ${short(s.senderAddress)}`} loading={sends === null}>
                {(s) => (
                  <Button label="Claim" variant="primary" size="sm" isDisabled={busy || now <= s.claimOpensAt || now >= s.expiresAt} onClick={() => run("Claim", (w) => client.claim(s, w.wallet))} />
                )}
              </Rows>
              {claimable(inbox, now).length > 1 && (
                <Button
                  label={`Claim all ${claimable(inbox, now).length}`}
                  isDisabled={busy}
                  onClick={async () => {
                    // One transaction each: the contract settles one send at a time.
                    for (const s of claimable(inbox, now)) {
                      if (!(await run("Claim", (w) => client.claim(s, w.wallet)))) break;
                    }
                  }}
                />
              )}
            </>
          ) : (
            <Trusted session={session} busy={busy} run={run} />
          )}

          {demo && session && (
            <aside className="demo">
              <h2>Demo</h2>
              <p>Both buttons work with real Preprod transactions.</p>
              <Button label="Send to a typo address" size="sm" onClick={() => { setPrefill({ to: KEYLESS, at: Date.now() }); setTab("send"); }} />
              <Button
                label="Try to claim early as a stranger would"
                size="sm"
                isDisabled={busy || !outbox.some((s) => now < s.claimOpensAt)}
                onClick={() => run("Early claim", (w) => client.unsafe().claim(outbox.find((s) => now < s.claimOpensAt)!, w.wallet))}
              />
              <p className="hint">The second needs a send of yours whose window is still shut. Your wallet signs, and the network refuses the transaction.</p>
            </aside>
          )}
        </section>

        <section className="yard">
          <Rail state={{ parcels }} label={`${parcels.length} payments on the rail`} />
          <p className="hint">
            {!configured ? "No chain data without a project id." : sends === null ? "Reading the chain…" : session ? `Your payments on the rail: ${shown.length}` : `Payments waiting on this contract: ${shown.length}`}
          </p>
        </section>
      </main>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Lockers />
      <p>{children}</p>
    </div>
  );
}

function Rows(props: {
  sends: PendingSend[];
  now: number;
  empty: string;
  loading: boolean;
  who: (s: PendingSend) => string;
  children: (s: PendingSend) => ReactNode;
}) {
  const { sends, now } = props;
  if (props.loading) return <p className="hint">Reading the chain…</p>;
  if (sends.length === 0) return <Empty>{props.empty}</Empty>;
  return (
    <ul className="rows">
      {sends.map((s) => (
        <li key={s.ref}>
          <div>
            <strong>
              {s.assets
                .filter((a) => s.assets.length === 1 || a.unit !== "lovelace")
                .map((a) => `${formatQuantity(a.unit, a.quantity)} ${formatUnit(a.unit)}`)
                .join(", ")}
            </strong>
            <span className="mono">{props.who(s)}</span>
          </div>
          <div className="when">
            {now > s.expiresAt ? (
              <Badge label="Expired" variant="orange" />
            ) : now > s.claimOpensAt ? (
              <>
                <Badge label="Claimable" variant="green" />
                <span className="mono">expires in {countdown(s.expiresAt - now)}</span>
              </>
            ) : (
              <>
                <Badge label="Window shut" />
                <span className="mono">opens in {countdown(s.claimOpensAt - now)}</span>
              </>
            )}
          </div>
          <div className="row-actions">{props.children(s)}</div>
        </li>
      ))}
    </ul>
  );
}

function SendForm({ session, params, outbox, busy, run, prefill }: {
  session: Session;
  params: Params | null;
  outbox: PendingSend[];
  busy: boolean;
  run: Run;
  prefill: { to: string; at: number } | null;
}) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("lovelace");
  const [expiry, setExpiry] = useState(4);
  const [trusted, setTrusted] = useState<boolean | null>(null);
  const [checked, setChecked] = useState(false);
  const [script, setScript] = useState(false);

  useEffect(() => {
    if (!prefill) return;
    setTo(prefill.to);
    setAmount("5");
    setUnit("lovelace");
    setExpiry(0);
  }, [prefill]);

  const target = credential(to);
  useEffect(() => {
    setTrusted(null);
    setChecked(false);
    if (!credential(to)) return;
    let live = true;
    client.isTrusted(session.address, to).then((t) => live && setTrusted(t), () => {});
    return () => {
      live = false;
    };
  }, [to, session.address]);

  const known = [...paid(session.address), ...outbox.map((s) => s.recipientAddress)];
  const imitates = target ? lookalikeOf(to, known) : null;
  const quantity = parseQuantity(unit, amount);
  const tooSmall = unit === "lovelace" && quantity !== null && quantity < MIN_SEND_LOVELACE;
  const tooLarge = quantity !== null && quantity > (session.balance[unit] ?? 0n);
  const units = Object.keys(session.balance).filter((u) => !u.startsWith(client.policyId));
  const expiries = EXPIRIES.filter((ms) => !params || (ms >= params.minExpiryMs && ms <= params.maxExpiryMs));
  const chosen = Math.min(expiry, expiries.length - 1);
  const ready =
    !busy && params !== null && target !== null && quantity !== null && !tooSmall && !tooLarge &&
    trusted !== null && (!imitates || checked) && (target.kind === "key" || script);

  async function submit() {
    const sent = await run("Send", async (s) => {
      const { txHash } = await client.send(s.wallet, {
        to,
        assets: [{ unit, quantity: quantity! }],
        expiresInMs: expiries[chosen]!,
        allowScriptRecipient: script,
      });
      remember(s.address, to);
      return txHash;
    });
    if (sent) {
      setTo("");
      setAmount("");
    }
  }

  return (
    <form
      className="send"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) submit();
      }}
    >
      <TextInput
        label="Recipient address"
        value={to}
        onChange={(v) => setTo(v.trim())}
        placeholder="addr_test1…"
        status={to && !target ? { type: "error", message: "Not a Preprod address" } : undefined}
      />
      {target && (
        <p className="address mono">
          <mark>{to.slice(0, 16)}</mark>{to.slice(16, -6)}<mark>{to.slice(-6)}</mark>
        </p>
      )}
      {imitates && (
        <Banner
          status="warning"
          title="This looks like an address you have paid, but it is a different one"
          // In full: a poisoned address copies exactly the characters a shortened one shows.
          description={<span className="mono compare"><span>You paid {imitates}</span><span>This one is {to}</span></span>}
        />
      )}
      {imitates && (
        <label className="check">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          I checked every character
        </label>
      )}
      {target?.kind === "script" && (
        <label className="check">
          <input type="checkbox" checked={script} onChange={(e) => setScript(e.target.checked)} />
          This is a smart contract or agent wallet that can claim
        </label>
      )}

      <div className="amount">
        <TextInput
          label="Amount"
          value={amount}
          onChange={setAmount}
          placeholder={unit === "lovelace" ? "10" : "100"}
          status={
            tooSmall ? { type: "error", message: "Send at least 2.5 ADA" }
              : tooLarge ? { type: "error", message: "More than the wallet holds" }
              : amount && quantity === null ? { type: "error", message: "Enter a number" }
              : undefined
          }
        />
        <label className="asset">
          Asset
          <select value={unit} onChange={(e) => setUnit(e.target.value)}>
            {(units.includes("lovelace") ? units : ["lovelace", ...units]).map((u) => (
              <option key={u} value={u}>{formatUnit(u)}</option>
            ))}
          </select>
        </label>
      </div>

      <Slider
        label="Returns to you if unclaimed after"
        min={0}
        max={expiries.length - 1}
        value={chosen}
        onChange={(v: number) => setExpiry(v)}
        valueDisplay="text"
        formatValue={(i: number) => {
          const hours = (expiries[i] ?? HOUR) / HOUR;
          return hours < 24 ? `${hours} h` : `${hours / 24} d`;
        }}
      />

      {trusted !== null && params && (
        <p className="terms">
          {trusted ? (
            <><Badge label="Trusted" variant="green" /> They have claimed from you before, so they can claim at once.</>
          ) : (
            <><Badge label="First time" variant="orange" /> Claim opens in {countdown(params.minUntrustedDelayMs)}. You can cancel until it is claimed.</>
          )}
        </p>
      )}
      <Button label="Send" variant="primary" type="submit" isDisabled={!ready} isLoading={busy} />
      <p className="hint">Do not use this for an exchange deposit address: an exchange cannot claim.</p>
    </form>
  );
}

function Trusted({ session, busy, run }: { session: Session; busy: boolean; run: Run }) {
  const [extra, setExtra] = useState("");
  const [trusted, setTrusted] = useState<string[] | null>(null);
  const held = Object.keys(session.balance).filter(
    (u) => u.startsWith(client.policyId) && u.length === client.policyId.length + 56,
  ).length;

  useEffect(() => {
    let live = true;
    const candidates = [...new Set([...paid(session.address), ...(credential(extra) ? [extra] : [])])];
    Promise.all(candidates.map(async (a) => ((await client.isTrusted(session.address, a)) ? a : null))).then(
      (found) => live && setTrusted(found.filter((a): a is string => a !== null)),
      () => live && setTrusted([]),
    );
    return () => {
      live = false;
    };
  }, [session, extra]);

  return (
    <div className="send">
      <p>Your wallet holds {held} trust receipt{held === 1 ? "" : "s"}. A receipt stores only a hash of the recipient, so this list shows the addresses this browser knows.</p>
      <TextInput label="Check another address" value={extra} onChange={(v) => setExtra(v.trim())} placeholder="addr_test1…" />
      {trusted === null ? (
        <p className="hint">Reading the chain…</p>
      ) : trusted.length === 0 ? (
        <Empty>No trusted recipient here yet. One appears after someone claims a first payment from you.</Empty>
      ) : (
        <ul className="rows">
          {trusted.map((a) => (
            <li key={a}>
              <span className="mono">{short(a)}</span>
              <Button label="Revoke" size="sm" isDisabled={busy} onClick={() => run("Revoke", (s) => client.revokeTrust(s.wallet, a))} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
