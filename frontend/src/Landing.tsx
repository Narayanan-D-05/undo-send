import { Padlock, Relay, Terminal } from "@lucasmarkes/hairline/react";
import { useEffect, useState } from "react";

import { explorer } from "./lib.js";
import { Logo } from "./Logo.js";
import { Rail } from "./Rail.js";
import type { Story } from "./scene.js";

type Params = Awaited<ReturnType<(typeof import("./chain.js"))["client"]["settings"]["fetch"]>>["params"];

const REPO = "https://github.com/Narayanan-D-05/undo-send";
// Real Preprod transactions from the product instance: docs/preprod-runs.md.
const PROOF: [string, string][] = [
  ["Send", "7c50096fc4848ec497872ec5d6c60ff23bcf673d2057a59bf2969171aed90757"],
  ["Claim", "6d1d4396f1df2944cdb4954878ff8b99deaef1c021b9fb3e8ebccce70f4dbed6"],
  ["Cancel", "71c536844cdf22ccf581c730be8dfefba77dbd54977adb657e705e592262ea0e"],
  ["Return after expiry", "140568d184bac4cf32cbb019217345791bb0249d387ac32475769d2f5322978d"],
  ["Token send returned", "eca996ee1a6fc70fb8efdaeebd6ab314f4b502c21bb9f45357bc146beca321f8"],
  ["Agent claim", "df0fc05a4d015747a195e12c093c087c0acd4ea44bbebbf68a32675698df276b"],
];

// Attacks the Preprod node refused on the test instance (1 minute delay).
const REFUSED = [
  "Poisoner claims before the window opens",
  "Someone else claims the send",
  "Recipient cancels the sender's send",
  "Poisoner creates a send in the victim's name",
  "Claim of a send falsely marked trusted",
  "Refund before expiry",
  "Claim after expiry",
  "Keeper keeps more than the allowed tip",
];

/** A link to one of the transactions above. */
function Seen({ what }: { what: string }) {
  const tx = PROOF.find(([name]) => name === what)![1];
  return (
    <p className="seen">
      <a href={explorer(tx)}>See a real one: <code>{tx.slice(0, 12)}…</code></a>
    </p>
  );
}

function Shot({ name, width, height, alt }: { name: string; width: number; height: number; alt: string }) {
  return <img className={`shot shot-${name}`} src={`/shots/${name}.jpg`} width={width} height={height} alt={alt} loading="lazy" />;
}

export function Landing() {
  const [story, setStory] = useState<Story>("hold");
  const [params, setParams] = useState<Params | null>(null);

  const [address, setAddress] = useState("");

  useEffect(() => {
    // Loaded after the first paint: the chain libraries are far larger than the page.
    void import("./chain.js").then(async ({ client, configured }) => {
      setAddress(client.address);
      if (configured) setParams((await client.settings.fetch()).params);
    }).catch(() => setParams(null));
  }, []);

  useEffect(() => {
    // The section crossing the middle of the screen drives the scene.
    const watch = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setStory((e.target as HTMLElement).dataset.story as Story);
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    document.querySelectorAll("[data-story]").forEach((el) => watch.observe(el));
    return () => watch.disconnect();
  }, []);

  return (
    <div className="landing">
      <header className="bar">
        <a className="brand" href="/">
          <Logo />
          Undo Send
        </a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#compare">Compare</a>
          <a href="#builders">For builders</a>
          <a href="#proof">Transactions</a>
        </nav>
        <a className="cta" href="/app">Open the app</a>
      </header>

      <div className="story">
        <div className="stage">
          <Rail
            state={{ story }}
            label="A parcel travels from sender to recipient and stops at a gate until it is claimed, cancelled or returned."
          />
        </div>

        <main className="acts">
          <section data-story="hold" className="act">
            <h1>Send it. Take it back until it is claimed.</h1>
            <p>Undo Send holds a Cardano payment in a contract. The recipient claims it. Until then you can cancel, and if nobody claims it, it returns to you.</p>
            <p className="actions">
              <a className="button solid" href="/app">Open the app</a>
              <a className="button" href="#proof">See the transactions</a>
            </p>
            {params && (
              <dl className="facts">
                <div><dt>Wait for a new recipient</dt><dd>{Math.round(params.minUntrustedDelayMs / 60_000)} min</dd></div>
                <div><dt>Fee when claimed</dt><dd>{(params.feeBps / 100).toFixed(2)}%</dd></div>
                <div><dt>Longest expiry</dt><dd>{Math.round(params.maxExpiryMs / 86_400_000)} days</dd></div>
              </dl>
            )}
          </section>

          <section data-story="poison" className="act" id="how">
            <h2>A look-alike address gets nothing early</h2>
            <p>On 20 December 2025 one wallet sent 49,999,950 USDT to a poisoned address copied from its history (<a href="https://www.theblock.co/post/383423">The Block</a>).</p>
            <p>Here a first-time recipient waits behind a claim window{params ? ` of ${Math.round(params.minUntrustedDelayMs / 60_000)} minutes` : ""}. Nobody gets through while it is shut, and you can cancel the whole time.</p>
            <Shot name="warning" width={726} height={535} alt="The send form warning that the address looks like one paid before, with both addresses in full." />
          </section>

          <section data-story="claim" className="act">
            <h2>Claimed: the recipient signs</h2>
            <p>Claiming proves that someone holds the key for that address. You get a trust receipt, and your next payment to them can be claimed at once.</p>
            {params && <p className="fact">Protocol fee on claim: {(params.feeBps / 100).toFixed(2)}%</p>}
            <Seen what="Claim" />
          </section>

          <section data-story="cancel" className="act">
            <h2>Cancelled: one signature from you</h2>
            <p>Sent to the wrong person, or changed your mind. Cancel any time before the claim, even while new claims are paused.</p>
            <Seen what="Cancel" />
          </section>

          <section data-story="return" className="act">
            <h2>Unclaimed: it comes home</h2>
            <p>A mistyped address has no key, so nobody can claim. After expiry anyone can send the funds back to you, and can keep only a small capped tip.</p>
            {params && <p className="fact">Keeper tip on this deployment: {params.keeperTipLovelace / 1e6} ADA</p>}
            <Seen what="Return after expiry" />
          </section>
        </main>
      </div>

      <section className="sheet tinted" id="compare">
        <h2>What changes when you send this way</h2>
        <table className="compare-table">
          <thead>
            <tr><th scope="col">When</th><th scope="col">A normal transfer</th><th scope="col">Undo Send</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">Nobody holds the address</th><td>The funds are gone</td><td>They return after expiry</td></tr>
            <tr><th scope="row">You copied a look-alike</th><td>It arrives at once</td><td>It waits, and you can cancel</td></tr>
            <tr><th scope="row">You change your mind</th><td>No way back</td><td>Cancel before the claim</td></tr>
            <tr><th scope="row">You have paid them before</th><td>It arrives at once</td><td>They can claim at once</td></tr>
            <tr><th scope="row">The recipient has to</th><td>Do nothing</td><td>Sign a claim, with a little ADA</td></tr>
            <tr><th scope="row">Protocol fee</th><td>None</td><td>{params ? `${(params.feeBps / 100).toFixed(2)}% when claimed` : "A small share when claimed"}</td></tr>
            <tr><th scope="row">Exchange deposit address</th><td>Works</td><td>Cannot claim</td></tr>
          </tbody>
        </table>
      </section>

      <section className="sheet" id="builders">
        <h2>For wallets, payroll and agents</h2>
        <div className="cells">
          <article>
            <Terminal />
            <h3>A few SDK calls</h3>
            <p>Send, claim, cancel and refund from one TypeScript client, with a keeper that returns expired payments.</p>
            <pre>{`const client = new UndoSend({
  provider, deployment,
  network: "preprod" });
await client.send(wallet, req);
await client.claim(s, payee);
await client.cancel(s, wallet);`}</pre>
          </article>
          <article>
            <Padlock />
            <h3>Rules live on chain</h3>
            <p>One Aiken validator holds the funds. Fees and delays come from a ContractsLibrary Settings UTxO, with hard caps in the script.</p>
            <pre>{[
              `new wait    ${params ? `${Math.round(params.minUntrustedDelayMs / 60_000)} min` : "…"}`,
              `claim fee   ${params ? `${(params.feeBps / 100).toFixed(2)}%` : "…"}`,
              `keeper tip  ${params ? `${params.keeperTipLovelace / 1e6} ADA` : "…"}`,
              `expiry      ${params ? `${params.minExpiryMs / 3_600_000} h to ${Math.round(params.maxExpiryMs / 86_400_000)} days` : "…"}`,
              "pause       stops claims only",
              "cancel      always open",
            ].join("\n")}</pre>
          </article>
          <article>
            <Relay />
            <h3>Agents can receive</h3>
            <p>A script recipient approves its claim by running as a withdraw-0, so smart wallets and agents can be paid the same way.</p>
            <pre>{`$ just agent
$ just agent-register
$ just send <to> <amt> --script
$ just agent-claim <tx#ix>
$ just agent-sweep
$ just notify`}</pre>
          </article>
        </div>
      </section>

      <section className="sheet night" id="proof">
        <h2>Real transactions on Preprod</h2>
        <table>
          <tbody>
            {PROOF.map(([what, tx]) => (
              <tr key={tx}>
                <th scope="row">{what}</th>
                <td><a href={explorer(tx)}>{tx.slice(0, 20)}…{tx.slice(-8)}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Refused by the network</h3>
        <ul className="refused">
          {REFUSED.map((what) => <li key={what}>{what}</li>)}
        </ul>
        <p>These ran on a test instance with a 1 minute delay. A refused transaction never reaches the chain, so it has no hash.</p>
        {address && <p>Script address <code>{address}</code></p>}
        <p><a href={`${REPO}/blob/main/docs/preprod-runs.md`}>Every run, with its hash</a></p>
      </section>

      <footer className="foot">
        <div className="lockup"><Logo size={72} /> Undo Send</div>
        <nav>
          <a href="/app">Open the app</a>
          <a href={REPO}>Source on GitHub</a>
          <a href={`${REPO}/blob/main/spec/undo_send.md`}>Contract rules</a>
          <a href={`${REPO}/blob/main/docs/preprod-runs.md`}>Preprod runs</a>
        </nav>
        <p>Unaudited, Preprod only. Exchange deposit addresses cannot claim.</p>
      </footer>
    </div>
  );
}
