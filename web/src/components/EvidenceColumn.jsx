import { Fragment } from "react";
import SharedEvidenceColumn from "../agent-run/EvidenceColumn";
import DiagramView from "./DiagramView";
import TokenView from "./TokenView";
import { DIAGRAMS, VIEWS } from "../quickConfig";
import { appsOf, handoffCarry, routeOf } from "../handoff";
import { Json, SourceTag, Tag } from "./Bits";
import { notRunText, ranCount } from "../lib";
import { HANDOFF_WHY } from "../chat";
import { visible } from "../safeText";
import { GoDeeper } from "./HandoffCard";

// Why this run went the way it did: how the use case was chosen, then what the run did (chat.js reasoningOf). The chat shows only the reply.
function Why({ steps, testId }) {
  if (!steps?.length) return null;
  return (
    <div className="evwhy" data-testid={testId}>
      <p className="kicker">Why</p>
      <ol className="steps">{steps.map((s, i) => <li key={i}><span className="steps__n">Step {i + 1}</span> {visible(s)}</li>)}</ol>
    </div>
  );
}

// The hand-off summary the evidence column shows while a Hand off use case is selected and has not been previewed.
export function HandoffSummary({ uc, catalog, vertical, userId }) {
  const all = (catalog?.tracks || []).flatMap((t) => t.usecases);
  const n = (f) => all.filter((u) => f(routeOf(u).route)).length;
  const mine = appsOf(routeOf(uc));
  const same = all.filter((u) => routeOf(u).route === "Hand off" && appsOf(routeOf(u)).some((a) => mine.includes(a)));
  return (
    <section className="evsum" aria-label="Hand-off" data-testid="handoff-summary">
      <Why steps={HANDOFF_WHY(uc)} testId="handoff-why" />
      <ul className="card-grid evsum__cards">
        <li className="card card--ok"><h3>Runs here · {n((r) => r === "Here" || r === "Here + go deeper")}</h3><p className="muted">One agent; the mock engine decides.</p></li>
        <li className="card"><h3>Hands off · {n((r) => r === "Hand off")}</h3><p className="muted">Opens its own standalone app, same tab.</p></li>
        <li className="card card--neutral"><h3>Guides · {n((r) => r === "Guide")}</h3><p className="muted">Learning pages and scripts, no lab yet.</p></li>
      </ul>
      <div className="evsum__carry">
        <div>
          <p className="kicker">Carried in the link</p>
          <dl className="kv">
            {(handoffCarry(uc.id, vertical, userId) || []).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className="mono">{v}</dd></Fragment>)}
          </dl>
        </div>
        <div>
          <p className="kicker">Never carried</p>
          <ul className="plain"><li>tokens</li><li>secrets or keys</li><li>cookies</li></ul>
        </div>
      </div>
      <p className="kicker">Everything this lab hands to {mine.map((a, i) => <Fragment key={a}>{i ? " or " : ""}<code>{a}</code></Fragment>)}</p>
      <ul className="evsum__list">{same.map((u) => <li key={u.id} data-current={u.id === uc.id ? "true" : undefined}><span className="mono">{u.id}</span> {u.title}</li>)}</ul>
      <p className="muted">Open goes in this tab; this chat is kept. This app does not check whether the other one is running (no outbound calls). If it does not load, start it from the Shelf.</p>
    </section>
  );
}

// Where each hop of this run ran: REAL (a real server), MOCK (this lab's engine) or NOT RUN, one tag per hop (rule 19: never mixed within a hop).
export function HopSources({ run }) {
  const hops = run?.hops || [];
  if (!hops.length) return null;
  const real = run.kind === "real" || run.kind === "live";
  return (
    <div className="evwhy evwhy--chips" data-testid="hop-sources">
      <p className="kicker">Where each hop ran</p>
      {run.realGate && run.realGate.real === false && <p className="muted" data-testid="hop-sources-why">Real mode, but this use case runs Mock: {visible(run.realGate.reason)}.</p>}
      {run.kind === "live" && <p className="muted">Real, identity provider only: two calls with the old worker client, nothing past the identity provider.</p>}
      <ol className="steps">
        {hops.map((h) => (
          <li key={`${h.n}-${h.kind}`} data-testid="hop-source" data-source={h.source || (h.mock ? "mock" : real ? "real" : "mock")}>
            <span className="steps__n">{h.n}</span> {visible(h.title || h.kind)} <SourceTag source={h.source || (h.mock ? "mock" : real ? "real" : "mock")} />
          </li>
        ))}
      </ol>
    </div>
  );
}

// What the banner above the views may claim: only outcomes the lab can name as a refusal, an approval wait or an allowance; anything else (a guided page,
// an identity-provider-only run, an error) shows its own word on a neutral card or nothing. Never ALLOWED for something that was not.
const BANNER_OUTCOME = { PERMIT: "PERMIT", REAL_PERMIT: "PERMIT", DELEGATE_AND_EXECUTE: "PERMIT", PERMIT_THEN_DENY: "DENY", REAL_DENY: "DENY", STEP_UP: "HOLD", HITL_REQUIRED: "HOLD", CIBA: "HOLD", REAL_HOLD: "HOLD" };
export function decisionOf(run, text) {
  if (!run || run.kind === "guided") return null;
  const o = String(run.outcome || "");
  const outcome = BANNER_OUTCOME[o] || (o.startsWith("DENY") ? "DENY" : o);
  // Real mode, but this use case is not one SE serves: the engine ran it on Mock, and the banner says so (rule 19).
  const mock = run.realGate && run.realGate.real === false ? "Ran on the Mock engine (Real mode, but this use case is not served by the real servers). " : "";
  return { outcome, text: (mock + String(text || "")).slice(0, 200) };
}

// The lab's evidence column is the shared agent-run EvidenceColumn (the same four views, starter card, reel strip, Replay and Save in every agent demo)
// with this lab's pieces in its slots: go deeper, Why and the hop sources above the view chips, the hand-off summary instead of the views, the lab's own
// Topology and Tokens, the Quick Config choice of view, and the use-case panel (Run, inputs, raw result) at the bottom.
//   live: what useRevealedHops returned for this run (hops arrive one by one for a run just received; a run shown again appears at once)
export default function EvidenceColumn({ run, live, mode, selHop, onSelect, config, onTab, onFull, vertical, resetSignal, lastRun, uc, catalog, userId, showHandoff, why, decisionText, saveTurns, stale = false, children }) {
  const hops = run?.hops || [];
  const shown = live.shown;
  const tabs = VIEWS.filter((v) => DIAGRAMS.includes(v) || config.views.tokens === "embedded");
  const tab = tabs.includes(config.tab) && (config.tab === "tokens" || config.views[config.tab] === "embedded") ? config.tab : null;
  const sel = selHop != null && shown.some((h) => h.n === selHop) ? selHop : null; // a hop that has not been drawn yet cannot be open
  const count = run ? `${run.useCase?.id} · ${ranCount(shown)} hops${notRunText(shown)}${run.kind === "real" ? " · REAL" : run.mode === "mock" ? " · MOCK engine" : run.mode === "live" ? " · LIVE, identity provider only" : ""}` : "nothing run yet";
  const tokens = run ? (
    <div data-testid="evidence-tokens">
      <p className="muted">The tokens this run used, raw and decoded. {run.kind === "real" ? <>Every one is a REAL token <Tag state="ok">REAL</Tag> from your PingOne environment, shown raw for teaching; they expire in minutes. Client secrets and your password are never sent to this page.</> : run.mode === "live" ? "A live token is masked: the server never sends its raw value." : <>Every one is a MOCK token <Tag state="info">MOCK</Tag> issued by this lab and signed with a public mock key; showing it raw is the point (education).</>}</p>
      <TokenView tokens={run.tokens} />
    </div>
  ) : undefined;
  const done = live.done; // Why and the hop list tell how the run went: not before the views have drawn it
  return (
    <SharedEvidenceColumn
      hops={hops} shown={shown} started={Boolean(run)} selected={sel} onSelect={onSelect} onCloseDetail={() => onSelect(null)}
      decision={run && done && !stale && !(uc && routeOf(uc).route === "Guide") ? decisionOf(run, decisionText) : null} /* a stale run's verdict is not the answer to the last prompt */
      views={tabs} view={tab} onView={onTab} JsonView={Json} holds="terminal"
      viewContent={{ topology: <DiagramView vertical={vertical} resetSignal={resetSignal} lastRun={lastRun} />, ...(tokens ? { tokens } : {}) }}
      count={count} working={Boolean(run) && live.playing}
      headerExtra={<button type="button" onClick={() => onFull("sequence")} data-testid="full-sequence" title="The sequence view on a page of its own">Full page</button>}
      lead={showHandoff ? null : (
        <>
          {stale && <p className="evstale" role="status" data-testid="evidence-stale">{stale === "empty" ? "This chat has no run yet." : "No run for your last prompt."} The evidence below is from {run.useCase?.id}, run earlier.</p>}
          {run && uc && run.useCase?.id === uc.id && <GoDeeper uc={uc} vertical={vertical} userId={userId} />}
          {run && done && (
            <details className="evmore" data-testid="evidence-more">
              <summary>Why this run went this way, and where each hop ran</summary>
              <Why steps={why} testId="evidence-why" />
              <HopSources run={run} />
            </details>
          )}
        </>
      )}
      replace={showHandoff ? <HandoffSummary uc={uc} catalog={catalog} vertical={vertical} userId={userId} /> : undefined}
      hint="Click a step, an actor or a tool-call pill for its full detail."
      onReplay={live.replay} onSkip={live.skip} saveTurns={saveTurns}
      noViewText="No evidence view is embedded. Pick a tab, or turn one on in Quick Config."
      starterCast={["browser", { id: "idp", label: mode === "live" ? "PingOne" : "Mock IdP" }, "agent", "gateway", "authorize", "mcp"]}
    >
      {children}
    </SharedEvidenceColumn>
  );
}
