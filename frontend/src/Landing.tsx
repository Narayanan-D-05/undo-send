import { Padlock, Relay, Terminal } from "@lucasmarkes/hairline/react";
import { useEffect, useState } from "react";

import { explorer } from "./lib.js";
import { Rail } from "./Rail.js";
import type { Story } from "./scene.js";

type Params = Awaited<ReturnType<(typeof import("./chain.js"))["client"]["settings"]["fetch"]>>["params"];

const REPO = "https://github.com/Narayanan-D-05/undo-send";
const TINT: Record<Story, string> = {
  hold: "--paper",
  poison: "--paper",
  claim: "--field-claim",
  cancel: "--field-cancel",
  return: "--field-return",
};

// Real Preprod transactions from the product instance: docs/preprod-runs.md.
const PROOF: [string, string][] = [
  ["Send", "7c50096fc4848ec497872ec5d6c60ff23bcf673d2057a59bf2969171aed90757"],
  ["Claim", "6d1d4396f1df2944cdb4954878ff8b99deaef1c021b9fb3e8ebccce70f4dbed6"],
  ["Cancel", "71c536844cdf22ccf581c730be8dfefba77dbd54977adb657e705e592262ea0e"],
  ["Return after expiry", "140568d184bac4cf32cbb019217345791bb0249d387ac32475769d2f5322978d"],
  ["Token send returned", "eca996ee1a6fc70fb8efdaeebd6ab314f4b502c21bb9f45357bc146beca321f8"],
  ["Agent claim", "df0fc05a4d015747a195e12c093c087c0acd4ea44bbebbf68a32675698df276b"],
];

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
        <a className="brand" href="/">Undo Send</a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#builders">For builders</a>
          <a href="#proof">Transactions</a>
        </nav>
        <a className="cta" href="/app">Open the app</a>
      </header>

      <div className="story" style={{ background: `var(${TINT[story]})` }}>
        <div className="stage" style={{ background: `var(${TINT[story]})` }}>
          <Rail
            state={{ story }}
            tint={TINT[story]}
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
          </section>

          <section data-story="poison" className="act" id="how">
            <h2>A look-alike address gets nothing early</h2>
            <p>On 20 December 2025 one wallet sent 49,999,950 USDT to a poisoned address copied from its history (<a href="https://www.theblock.co/post/383423">The Block</a>).</p>
            <p>Here a first-time recipient waits behind a claim window{params ? ` of ${Math.round(params.minUntrustedDelayMs / 60_000)} minutes` : ""}. Nobody gets through while it is shut, and you can cancel the whole time.</p>
          </section>

          <section data-story="claim" className="act">
            <h2>Claimed: the recipient signs</h2>
            <p>Claiming proves that someone holds the key for that address. You get a trust receipt, and your next payment to them can be claimed at once.</p>
            {params && <p className="fact">Protocol fee on claim: {(params.feeBps / 100).toFixed(2)}%</p>}
          </section>

          <section data-story="cancel" className="act">
            <h2>Cancelled: one signature from you</h2>
            <p>Sent to the wrong person, or changed your mind. Cancel any time before the claim, even while new claims are paused.</p>
          </section>

          <section data-story="return" className="act">
            <h2>Unclaimed: it comes home</h2>
            <p>A mistyped address has no key, so nobody can claim. After expiry anyone can send the funds back to you, and can keep only a small capped tip.</p>
            {params && <p className="fact">Keeper tip on this deployment: {params.keeperTipLovelace / 1e6} ADA</p>}
          </section>
        </main>
      </div>

      <section className="sheet" id="builders">
        <h2>For wallets, payroll and agents</h2>
        <div className="cells">
          <article>
            <Terminal />
            <h3>One SDK call</h3>
            <pre>{`const client = new UndoSend({
  provider, network, deployment });
await client.send(wallet, { to, assets });`}</pre>
          </article>
          <article>
            <Padlock />
            <h3>Rules live on chain</h3>
            <p>One Aiken validator holds the funds. Fees and delays come from a ContractsLibrary Settings UTxO, with hard caps in the script.</p>
          </article>
          <article>
            <Relay />
            <h3>Agents can receive</h3>
            <p>A script recipient approves its claim by running as a withdraw-0, so smart wallets and agents can be paid the same way.</p>
          </article>
        </div>
      </section>

      <section className="sheet" id="proof">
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
        {address && <p>Script address <code>{address}</code></p>}
        <p><a href={`${REPO}/blob/main/docs/preprod-runs.md`}>Every run, including the attacks the network refused</a></p>
      </section>

      <footer className="bar">
        <span>Unaudited, Preprod only. Exchange deposit addresses cannot claim.</span>
        <a href={REPO}>Source on GitHub</a>
      </footer>
    </div>
  );
}
