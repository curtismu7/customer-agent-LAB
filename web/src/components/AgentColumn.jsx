import SharedAgentColumn from "../agent-run/AgentColumn";
import { governanceOf } from "../agent-run/governance";
import { outcomeState } from "../lib";
import { replyOf } from "../chat";
import { routeOf } from "../handoff";
import { Tag } from "./Bits";
import Turn from "./Turn";

// The lab's agent column is the shared agent-run AgentColumn (every agent demo has the same one) fed this lab's data and its own pieces through the
// slots: the turn (Turn.jsx: reply, hand-off card, approval card, notes, restored text), the four starter cards, the "What to type" prompt picker
// (groups: Runs here / Opens its own app) and the composer. Nothing the lab's own column had is dropped.

const STATUS = { idle: "idle", running: "running", waiting: "waiting", handoff: "handoff", done: "done", refused: "refused" };

// "Airlines · AirGuard Airlines": the vertical's name, then its brand when that says something more.
export const verticalHeading = (id, label) => {
  const name = String(id || "").replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  return label && label.toLowerCase() !== name.toLowerCase() ? `${name} · ${label}` : name || label || "";
};
const opensApp = (p) => p.route === "Hand off";

// First open: the agent's name and four starter cards from the vertical's prompts.
function Starters({ agent, brand, prompts, onSay, stub }) {
  return (
    <div className="starters" data-testid="starters">
      <span className="avatar avatar--agent avatar--big" aria-hidden="true">AI</span>
      <h2 className="starters__title"><span className="step-num" aria-hidden="true">1</span>{agent || "The agent"} at {brand || "the demo company"}</h2>
      <p className="muted">Type what a customer would say. Each prompt runs one use case and the evidence column draws every hop.</p>
      {!stub && (
        <ul className="starters__grid">
          {prompts.filter((p) => !opensApp(p)).slice(0, 4).map((p) => (
            <li key={p.uc}>
              <button type="button" className="starter" onClick={() => onSay(p.text, "starter")} data-testid={`starter-${p.uc}`}>
                <Tag state={outcomeState(p.expectedOutcome)}>{p.uc} · {p.expectedOutcome}</Tag>
                <b>{p.text}</b>
                <span className="muted">{p.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted">Several-agent and in-depth use cases open their own app (marked "Opens" in the list).</p>
    </div>
  );
}

// The shared column's own turn shape: what its smart scroll, its busy state and its history read. The lab's turn (the real one) rides along as `lab`.
export function sharedTurn(t) {
  if (t.status === "note") return { id: t.id, lab: t };
  const run = t.result?.ok ? t.result.body.run : null;
  const guide = t.uc && routeOf(t.uc).route === "Guide";
  const reply = run && !guide ? replyOf(run) : null;
  return { id: t.id, you: t.said, working: t.status === "running", text: reply ? reply.text || "" : "", extra: reply?.approval ? 1 : 0, governance: reply ? governanceOf(run.hops) : null, lab: t };
}
// The prompts the visitor typed or picked from What to type (not the synthetic "Run UC (picked from the list)" lines), for Up / Down and "tried".
export const promptsOf = (turns) => turns.filter((t) => t.status !== "note" && t.said && t.how !== "picked").map((t) => t.said);

export default function AgentColumn({ agent, brand, userId, vertical, verticalLabel, stub, prompts, turns, status, onSay, onHop, onPreview, running, now }) {
  const heading = verticalHeading(vertical, verticalLabel);
  const here = prompts.filter((p) => !opensApp(p));
  const away = prompts.filter(opensApp);
  const item = (p) => ({ id: p.uc, text: p.text, title: `${opensApp(p) ? "Hands off" : "Runs"} ${p.uc} ${p.title}`, testId: `wtt-${p.uc}`, onPick: () => onSay(p.text, "chip") });
  const picker = !stub && prompts.length > 0
    ? { heading: `What to type · ${heading}`, label: "Pick a prompt to run", groups: [{ label: "Runs here", items: here.map(item) }, ...(away.length ? [{ label: "Opens its own app", items: away.map(item) }] : [])] }
    : null;
  const note = stub ? <p className="muted" data-testid="wtt-stub">{heading}: no demo pack yet. Pick Banking, Healthcare or Retail to chat.</p> : prompts.length === 0 ? <p className="muted">Loading the prompts...</p> : null;
  const foot = picker ? null : <section className="wtt" aria-label={`What to type, ${heading}`} data-testid="what-to-type"><p className="kicker" data-testid="wtt-heading">What to type · {heading}</p>{note}</section>;
  const mapped = turns.map(sharedTurn);
  const last = turns[turns.length - 1];
  return (
    <SharedAgentColumn
      agent={{ initials: "AI", name: agent || "agent", actingFor: `${userId || "the customer"} · ${brand || verticalLabel}` }}
      status={STATUS[status] || "idle"}
      now={now}
      starter={<Starters agent={agent} brand={brand} prompts={prompts} onSay={onSay} stub={stub} />}
      turns={mapped}
      renderTurn={(st) => <Turn key={st.id} turn={st.lab} governance={st.governance} onHop={onHop} onPreview={onPreview} userId={userId} running={running} />}
      scrollKey={last ? `${last.id}:${last.status}` : ""}
      picker={picker}
      foot={foot}
      composer={{ kind: "chat", onSubmit: (text) => onSay(text, "typed"), running, maxLength: 400, history: promptsOf(turns), placeholder: stub ? "No demo pack for this vertical yet" : "Type what a customer would say" }}
    />
  );
}

export const statusOf = (turn) => {
  if (!turn) return "idle";
  if (turn.status === "running") return "running";
  if (turn.status === "nomatch") return "idle";
  const res = turn.result;
  if (res && !res.ok) return "refused";
  if (!res && turn.uc && routeOf(turn.uc).route === "Hand off") return "handoff";
  const o = res?.body?.run?.outcome;
  if (o === "STEP_UP" || o === "HITL_REQUIRED" || o === "CIBA") return "waiting";
  return res ? "done" : "idle";
};
