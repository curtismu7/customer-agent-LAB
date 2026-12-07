import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { forgetWorkspace, workspaceId } from "./workspace";
import { catalog, mockApi, RAW, runBody } from "./testFixtures";
import { matchPrompt, normalize } from "./chat";
import { handoffCarry, handoffHref, PROXY_PATHS } from "./handoff";
import { HandoffCard } from "./components/HandoffCard";
import { RouteTag } from "./components/UseCasePicker";
import { HandoffSummary } from "./components/EvidenceColumn";
import { HANDOFF_WHY } from "./chat";
import ExtraPage from "./components/ExtraPage";
import { DEFAULTS, cleanConfig, chooseTab, setView } from "./quickConfig";
import PROMPTS_DATA from "../../data/prompts.json";
import HANDOFF_DATA from "../../data/handoff.json";
import { AIRLINE } from "../../server/src/brand/airlineBrand.js";

// The fixture catalog plus the routes and prompts the Step 1 UI reads. UC2.6 is a computed hand-off, UC-LEARN2 a guided one. UC2 runs here and
// opens the Agent to agent page; its route is the real one from data/handoff.json (owner, 2026-11-09: keep #page-a2a).
const ROUTES = { UC1: { route: "Here + go deeper", app: "delegation-lab", basis: "named in lab entry" }, "UC-LEARN2": { route: "Hand off", app: "pingone-mcp-inspector", basis: "named in lab entry" } };
const A2A_UC = { id: "UC2", track: "foundations", title: "A2A delegation", buyerStory: "b", pingOneSolution: "s", trigger: { type: "chip", text: "hand off to a specialist" }, expectedOutcome: "PERMIT", evidence: { tokenChain: [], activity: [] }, maturity: "works", productRoles: {}, primaryTool: null, needs: [], flag: null, opens: "a2a", linkOut: null, tool: null, live: { status: "idp-only", message: "m" }, guided: false, labInputs: {}, route: HANDOFF_DATA.routes.UC2 };
const HANDOFF_UC = { id: "UC2.6", track: "foundations", title: "A2A generalist mismatch", buyerStory: "b", pingOneSolution: "s", trigger: { type: "chip", text: "simulate an agent identity mismatch" }, expectedOutcome: "PERMIT", evidence: { tokenChain: [], activity: [] }, maturity: "works", productRoles: {}, primaryTool: null, needs: [], flag: null, opens: "none", linkOut: null, tool: null, live: { status: "idp-only", message: "m" }, guided: false, labInputs: {}, route: { route: "Hand off", app: "a2a-lab", basis: "named in lab entry" } };
const PROMPTS = [
  { uc: "UC1", text: "show my itinerary", title: "Delegated access (consent only)", track: "foundations", expectedOutcome: "PERMIT", route: "Here + go deeper" },
  { uc: "UC7", text: "refund $600 for my cancelled flight", title: "Transfer needs step-up", track: "controls", expectedOutcome: "STEP_UP", route: "Here + go deeper" },
  { uc: "UC5", text: "use the wrong scope", title: "Wrong or insufficient scope", track: "attacks", expectedOutcome: "DENY_403", route: "Here" },
  { uc: "UC2", text: "hand off to a specialist", title: "A2A delegation", track: "foundations", expectedOutcome: "PERMIT", route: HANDOFF_DATA.routes.UC2.route },
  { uc: "UC2.6", text: "simulate an agent identity mismatch", title: "A2A generalist mismatch", track: "foundations", expectedOutcome: "PERMIT", route: "Hand off" },
];
const routed = (vertical) => {
  const c = catalog(vertical);
  c.tracks = c.tracks.map((t) => ({ ...t, usecases: t.usecases.map((u) => ({ ...u, route: ROUTES[u.id] || { route: "Here", app: null, basis: null } })) }));
  const f = c.tracks.find((t) => t.track === "foundations"); f.usecases = [...f.usecases, A2A_UC, HANDOFF_UC]; f.count += 2; c.total += 2;
  return c;
};
const STORY_CAST = { castAgent: "passenger-chat-agent", castBrand: AIRLINE.name, castUser: "emma.hartley", castUser2: "noah.reyes", castHost: AIRLINE.host };
function api(state = {}) {
  const inner = mockApi(state);
  const fn = (url, opts = {}) => {
    const path = String(url).split("?")[0];
    const q = new URLSearchParams(String(url).split("?")[1] || "");
    const json = (status, body) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
    if (path === "/api/usecases") { inner(url, opts); const c = routed(q.get("vertical") || "airlines"); if (state.extraUc) { c.tracks[0].usecases.push(...state.extraUc); c.total += state.extraUc.length; } return json(200, c); }
    if (path === "/api/prompts") { inner(url, opts); const v = q.get("vertical") || "airlines"; return json(200, { vertical: v, pack: v === "government" ? "stub" : "full", prompts: v === "government" ? [] : state.prompts || PROMPTS }); }
    if (path === "/api/story") return inner(url, opts).then(async (r) => (r.ok ? json(200, { ...(await r.json()), cast: STORY_CAST }) : r));
    if (path === "/api/brain") { inner(url, opts); return json(200, { schema: "customer-agent-brain/1", configured: false, available: false, label: null, reason: "off", message: "No local model is configured for this lab (CAL_BRAIN_URL is not set).", ...(state.brain || {}) }); }
    if (path === "/api/brain/pick") { inner(url, opts); return json(200, state.pick ? state.pick(JSON.parse(opts.body)) : { ok: false, reason: "off", message: "No local model is configured for this lab (CAL_BRAIN_URL is not set)." }); }
    return inner(url, opts);
  };
  fn.calls = inner.calls; fn.state = inner.state;
  return fn;
}
let A;
const boot = async (state) => {
  A = api(state); vi.stubGlobal("fetch", A);
  const view = render(<App />);
  await screen.findByTestId("uc-UC1");
  await screen.findByTestId("wtt-select");
  await waitFor(() => expect(screen.getByTestId("agent-column").textContent).toMatch(/passenger-chat-agent/));
  return view;
};
const posts = (id) => A.calls.filter((c) => c.method === "POST" && c.path === `/api/run/${id}`);
// A chat turn shows the message and one reply only: no reasoning, token cards or hop pills (they are in the evidence column).
const onlyReply = (turn) => {
  for (const id of ["turn-reasoning", "turn-tokens", "turn-pills", "turn-not-run"]) expect(within(turn).queryByTestId(id), id).toBeNull();
  expect(within(turn).queryAllByRole("button", { name: /^Hop \d/ })).toHaveLength(0);
  expect(turn.textContent).not.toMatch(/Reasoning|Tokens used|Step 1|routing table|sub emma\.hartley/);
  expect([...turn.children].map((c) => c.className)).toEqual(["turn__you", "turn__agent"]);
  expect(within(turn).getAllByTestId("turn-said")).toHaveLength(1);
  expect(within(turn).getAllByTestId("turn-reply")).toHaveLength(1);
};

beforeEach(() => { window.location.hash = ""; window.sessionStorage.clear(); window.localStorage.clear(); forgetWorkspace(); document.documentElement.removeAttribute("data-theme"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); });

describe("Agno layout: setup sidebar, agent column, evidence column", () => {
  test("the shell bar holds the app name, the pill nav, Mock | Real, Quick Config, Reset, Presenter and the theme; no banner follows it", async () => {
    await boot();
    const bar = document.querySelector(".shell-bar");
    expect(within(bar).getByRole("heading", { level: 1 }).textContent).toBe("Customer Agent LAB");
    for (const id of ["nav", "top-menu", "qc-open", "reset", "presenter", "theme-select"]) expect(within(bar).getByTestId(id)).toBeTruthy();
    expect(screen.queryByTestId("banner")).toBeNull();
    expect(document.querySelector(".banner")).toBeNull();
  });

  test("the sidebar has New chat, the gateway line, One agent | Several, agent, brain (llama.cpp off when not configured), vertical, the use cases with route tags, and sessions", async () => {
    await boot();
    const side = screen.getByTestId("setup");
    expect(within(side).getByTestId("new-chat")).toBeTruthy();
    expect(within(side).getByTestId("gateway-status").textContent).toContain(`gateway.${AIRLINE.emailDomain}`);
    expect(within(side).getByTestId("mode-one").getAttribute("aria-pressed")).toBe("true");
    expect(within(side).getByTestId("agent-select").value).toBe("passenger-chat-agent");
    const brain = within(side).getByTestId("brain-select");
    expect(brain.value).toBe("scripted");
    expect(within(brain).getByText("llama.cpp · not configured").disabled).toBe(true);
    expect(within(screen.getByTestId("uc-UC1")).getByTestId("route-tag").textContent).toBe("PERMIT +");
    expect(within(screen.getByTestId("uc-UC2.6")).getByTestId("route-tag").textContent).toBe("Opens a2a-lab");
    expect(within(screen.getByTestId("uc-UC5")).getByTestId("route-tag").textContent).toBe("DENY_403");
    expect(within(side).getByTestId("sessions-empty")).toBeTruthy();
  });

  test("Several narrows the list to the hand-offs and says why", async () => {
    await boot();
    const u = userEvent.setup();
    await u.click(screen.getByTestId("mode-several"));
    expect(screen.getByTestId("several-note").textContent).toMatch(/run in their own apps/);
    expect(screen.queryByTestId("uc-UC1")).toBeNull();
    expect(screen.getByTestId("uc-UC2.6")).toBeTruthy();
  });
});

// What to type is a drop-down (owner amendment 2): choosing an option sends it, as a chip click did.
const pickPrompt = (user, uc) => user.selectOptions(screen.getByTestId("wtt-select"), uc);

describe("What to type and the Scripted brain", () => {
  test("first open shows starter cards and the What to type chips for the vertical; a chip runs its use case and the reply is built from the run", async () => {
    await boot();
    expect(screen.getByTestId("starters")).toBeTruthy();
    expect(screen.getByTestId("wtt-heading").textContent).toBe(`What to type · Airlines · ${AIRLINE.name}`);
    const groups = [...screen.getByTestId("wtt-select").querySelectorAll("optgroup")];
    expect(groups.map((g) => g.label)).toEqual(["Runs here", "Opens its own app"]);
    expect([...groups[1].querySelectorAll("option")].map((o) => o.textContent)).toEqual(["simulate an agent identity mismatch"]);
    expect(screen.queryByTestId("starter-UC2.6")).toBeNull(); // starter cards are prompts that run here
    expect(PROMPTS.map((p) => screen.getByTestId("wtt-select").querySelector(`option[value="${p.uc}"]`)?.textContent)).toEqual(PROMPTS.map((p) => p.text));
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    expect(posts("UC1")).toHaveLength(1);
    expect(posts("UC1")[0].body).toEqual({ vertical: "airlines", persona: "standard", said: "show my itinerary", brain: "scripted" });
    expect(within(turn).getByTestId("turn-said").textContent).toBe("show my itinerary");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-who").textContent).toBe("Agent");
    expect(within(turn).getByTestId("turn-outcome").textContent).toBe("PERMIT");
    // the reasoning, the hops and the tokens are still in the evidence column
    expect(screen.getByTestId("evidence-why").textContent).toMatch(/Matched your words to UC1 Delegated access/);
    expect(screen.getByTestId("evidence-count").textContent).toMatch(/UC1 · 4 hops/);
    await u.click(screen.getByTestId("evtab-tokens"));
    expect(screen.getByTestId("evidence-tokens").textContent).toMatch(/user token \(MOCK\)/);
    expect(screen.getByTestId("agent-status").textContent).toBe("Done");
    expect(screen.queryByTestId("starters")).toBeNull();
    expect(screen.getByTestId("what-to-type")).toBeTruthy(); // always visible
  });

  test("typing a prompt (any case, extra spaces) runs its use case; words that match nothing say so and run nothing; typed text stays inert", async () => {
    await boot();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "  REFUND $600 for   my cancelled flight{Enter}");
    await screen.findByTestId("turn-answer");
    expect(posts("UC7")).toHaveLength(1);
    await u.type(screen.getByTestId("composer-input"), "<img src=x onerror=alert(1)> what is the meaning of life{Enter}");
    await screen.findByTestId("turn-nomatch");
    expect(A.calls.filter((c) => c.method === "POST" && c.path.startsWith("/api/run/"))).toHaveLength(1);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getAllByTestId("turn-said")[1].textContent).toMatch(/^<img src=x/);
  });

  test("a prompt that matches nothing says the evidence on screen is from the earlier run, and drops that run's verdict; the next real run clears the note", async () => {
    await boot();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "show my itinerary{Enter}");
    await screen.findByTestId("turn-answer");
    await waitFor(() => expect(screen.getByTestId("evidence-more")).toBeTruthy());
    expect(screen.queryByTestId("evidence-stale")).toBeNull();
    await u.type(screen.getByTestId("composer-input"), "what is the meaning of life{Enter}");
    await screen.findByTestId("turn-nomatch");
    expect(screen.getByTestId("evidence-stale").textContent).toMatch(/No run for your last prompt\. The evidence below is from UC1, run earlier\./);
    expect(screen.queryByTestId("verdict-banner")).toBeNull();
    await u.type(screen.getByTestId("composer-input"), "show my itinerary{Enter}");
    await waitFor(() => expect(screen.queryByTestId("evidence-stale")).toBeNull());
  });

  test("New chat leaves old evidence on screen beside an empty chat: it is labelled as earlier, and the old verdict is not shown", async () => {
    await boot();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "show my itinerary{Enter}");
    await screen.findByTestId("turn-answer");
    await waitFor(() => expect(screen.getByTestId("evidence-more")).toBeTruthy());
    expect(screen.queryByTestId("evidence-stale")).toBeNull();
    await u.click(screen.getByTestId("new-chat"));
    await waitFor(() => expect(screen.getByTestId("evidence-stale").textContent).toMatch(/This chat has no run yet\. The evidence below is from UC1, run earlier\./));
    expect(screen.queryByTestId("verdict-banner")).toBeNull();
  });

  test("picking a use case from the list after a no-match prompt or New chat is the visitor's own choice: no stale note, and the verdict shows", async () => {
    await boot();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "show my itinerary{Enter}");
    await screen.findByTestId("turn-answer");
    await u.type(screen.getByTestId("composer-input"), "what is the meaning of life{Enter}");
    await screen.findByTestId("turn-nomatch");
    expect(screen.getByTestId("evidence-stale")).toBeTruthy();
    await u.click(screen.getByTestId("uc-UC1"));
    await waitFor(() => expect(screen.queryByTestId("evidence-stale")).toBeNull());
    expect(screen.getByTestId("verdict-banner")).toBeTruthy();
    await u.click(screen.getByTestId("new-chat"));
    await waitFor(() => expect(screen.getByTestId("evidence-stale")).toBeTruthy());
    await u.click(screen.getByTestId("uc-UC1"));
    await waitFor(() => expect(screen.queryByTestId("evidence-stale")).toBeNull());
    expect(screen.getByTestId("verdict-banner")).toBeTruthy();
  });

  test("the reasoning and the hop sources sit in one closed details under the verdict; they stay in the page for assistive tech and tests", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    const more = await screen.findByTestId("evidence-more");
    expect(more.tagName).toBe("DETAILS");
    expect(more.hasAttribute("open")).toBe(false);
    expect(within(more).getByTestId("evidence-why")).toBeTruthy();
  });

  test("hops not in this run: the chat shows no pill and no count; the evidence header says +M not in this run and the Why counts the hops that ran", async () => {
    const base = runBody().run.hops;
    const skips = ["step-up", "vault-key-inject"].map((kind, i) => ({ ...base[0], n: base.length + i + 1, kind, label: kind, verdict: "skip", traceparent: undefined, request: {}, response: {} }));
    await boot({ runAnswer: (id) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(runBody(id, { hops: [...base, ...skips] })) }) });
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    onlyReply(turn);
    expect(screen.getByTestId("evidence-why").textContent).toMatch(new RegExp(`Ran ${base.length} hops in the mock engine`));
    expect(screen.getByTestId("evidence-count").textContent).toMatch(new RegExp(`· ${base.length} hops · \\+2 not in this run`));
  });

  test("a step-up outcome is an approval card labelled Authorize that says the hold is simulated, and the header says Waiting for you", async () => {
    await boot({ runAnswer: (id) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(runBody(id, { outcome: "STEP_UP", hops: [...runBody().run.hops.slice(0, 3), { ...runBody().run.hops[3], verdict: "obligation" }] })) }) });
    const u = userEvent.setup();
    await pickPrompt(u, "UC7");
    const card = await screen.findByTestId("turn-approval");
    expect(card.textContent).toMatch(/Step-up needed/);
    expect(card.textContent).toMatch(/simulated/);
    expect(screen.queryByTestId("turn-answer")).toBeNull();
    expect(screen.getByTestId("agent-status").textContent).toBe("Waiting for you");
    const turn = screen.getByTestId("turn");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-who").textContent).toBe("Authorize");
    expect(card.textContent).not.toMatch(/engine computed/); // the narration is not repeated in the card
    // the held hop is still in the evidence: See evidence opens it
    await u.click(within(turn).getByTestId("turn-evidence"));
    expect((await screen.findByTestId("step-detail")).getAttribute("aria-label")).toBe("Step 4 detail");
  });

  test("a stub vertical says it has no demo pack yet and shows no chips", async () => {
    await boot();
    fireEvent.change(screen.getByTestId("vertical"), { target: { value: "government" } });
    await screen.findByTestId("wtt-stub");
    expect(screen.getByTestId("wtt-stub").textContent).toMatch(/no demo pack yet/);
    expect(screen.queryByTestId("wtt-select")).toBeNull();
  });

  test("See evidence on a turn brings the evidence column back to that run's sequence", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    await u.click(screen.getByTestId("evtab-tokens"));
    expect(screen.getByTestId("evtab-sequence").getAttribute("aria-pressed")).toBe("false");
    await u.click(screen.getByTestId("turn-evidence"));
    expect(screen.getByTestId("evtab-sequence").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("evidence-count").textContent).toMatch(/^UC1 · 4 hops/);
  });

  test("New chat clears the conversation and brings the starter cards back; sessions list this workspace's runs", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    await waitFor(() => expect(screen.getAllByTestId("session-row")).toHaveLength(1));
    expect(screen.getByTestId("session-row").textContent).toMatch(/#1 UC1.*PERMIT/);
    await u.click(screen.getByTestId("new-chat"));
    expect(screen.queryByTestId("turn")).toBeNull();
    expect(screen.getByTestId("starters")).toBeTruthy();
  });
});

describe("the matcher on the real data: every shown prompt runs its use case", () => {
  test("in every vertical each prompt's own text matches its own use case, and nothing matches empty or unrelated text", () => {
    for (const [v, list] of Object.entries(PROMPTS_DATA.verticals)) {
      for (const p of list) expect(matchPrompt(p.text, list)?.uc, `${v} ${p.uc}`).toBe(p.uc);
      for (const p of list) expect(matchPrompt(`  ${p.text.toUpperCase()}!! `, list)?.uc, `${v} ${p.uc} loose`).toBe(p.uc);
      expect(matchPrompt("", list)).toBeNull();
      expect(matchPrompt("tell me a joke about penguins", list)).toBeNull();
    }
  });

  test("a close match needs 80% of a prompt's words and no tie; input is capped and never evaluated", () => {
    const list = PROMPTS_DATA.verticals.banking;
    expect(matchPrompt("please show my mortgage now", list)).toEqual({ uc: "UC33", text: "show my mortgage", how: "close" });
    expect(matchPrompt("show my", list)).toBeNull();
    expect(normalize("x".repeat(5000)).length).toBe(400);
    expect(normalize("Show’s  <b>MY</b>")).toBe("show's b my b");
  });
});

describe("hand-off and go deeper", () => {
  test("a hand-off picked in the sidebar answers in one line with Open (or Start from the Shelf) and Preview here; why, the ids and the basis are in the evidence summary", async () => {
    await boot();
    const u = userEvent.setup();
    await u.click(screen.getByTestId("uc-UC2.6"));
    const turn = screen.getByTestId("turn");
    expect(within(turn).getByTestId("turn-said").textContent).toBe("UC2.6 A2A generalist mismatch (picked from the list)");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-handoff-say").textContent).toBe("This is handled in a2a-lab, its own app.");
    const why = screen.getByTestId("handoff-why").textContent;
    expect(why).toMatch(/UC2\.6 needs several agents or the product's own pages, so it runs in its own app/);
    expect(why).toMatch(/Its home is a2a-lab \(routing table: named in lab entry\)/);
    expect(screen.getByTestId("agent-status").textContent).toBe("Ready to hand off");
    expect(screen.getAllByTestId("handoff-card")).toHaveLength(1); // in the reply, not repeated in the use case panel
    const card = within(turn).getByTestId("handoff-card");
    expect(card.textContent).not.toMatch(/named in lab entry|Carried|Never carried/);
    const summary = screen.getByTestId("handoff-summary");
    expect([...summary.querySelectorAll("dt")].map((d) => `${d.textContent}=${d.nextElementSibling.textContent}`).join("")).toBe("from=customer-agentuc=UC2.6vertical=airlinesuser=emma.hartley");
    expect(summary.textContent).toMatch(/Never carried/);
    expect(within(screen.getByTestId("uc-UC2.6")).getByTestId("route-tag").getAttribute("title")).toMatch(/routing table: named in lab entry/);
    expect(within(card).getByTestId("handoff-open-shelf").textContent).toMatch(/Start a2a-lab from the Shelf/);
    expect(within(card).queryByTestId("handoff-open")).toBeNull();
    expect(screen.getByTestId("handoff-summary").textContent).toMatch(/Hands off · 2/);
    expect(document.querySelectorAll(".agno a[href], .content a[href]")).toHaveLength(0); // the page itself renders no links (the header's Shelf/Help links are not page content)
    await u.click(within(card).getByTestId("handoff-preview"));
    await waitFor(() => expect(posts("UC2.6")).toHaveLength(1));
    await screen.findByTestId("turn-answer");
    expect(screen.queryByTestId("handoff-summary")).toBeNull();
  });

  test("the Opens its own app chip answers with the hand-off reply and card, runs nothing, and the status reads Ready to hand off", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC2.6");
    const turn = screen.getByTestId("turn");
    expect(turn.getAttribute("data-status")).toBe("handoff");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-handoff-say").textContent).toBe("This is handled in a2a-lab, its own app.");
    expect(within(turn).getByTestId("handoff-card")).toBeTruthy();
    expect(screen.getByTestId("agent-status").textContent).toBe("Ready to hand off");
    expect(A.calls.filter((c) => c.method === "POST" && c.path.startsWith("/api/run/"))).toHaveLength(0);
  });

  test("a guided hand-off has no Preview here", async () => {
    await boot();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("search"), "inspector");
    await u.click(screen.getByTestId("uc-UC-LEARN2"));
    expect(within(screen.getByTestId("handoff-card")).queryByTestId("handoff-preview")).toBeNull();
  });

  test("under the lab proxy the Open button carries a relative path from the allow-list with ids only", async () => {
    window.history.replaceState(null, "", "/customer-agent/");
    await boot();
    const u = userEvent.setup();
    await u.click(screen.getByTestId("uc-UC2.6"));
    const open = screen.getByTestId("handoff-open");
    expect(open.textContent).toBe("Open a2a-lab");
    expect(open.getAttribute("data-href")).toBe("../a2a-lab/?from=customer-agent&uc=UC2.6&vertical=airlines&user=emma.hartley");
    // the evidence summary lists exactly what the link carries, in order
    const summary = screen.getByTestId("handoff-summary");
    expect([...summary.querySelectorAll("dt")].map((d) => `${d.textContent}=${d.nextElementSibling.textContent}`)).toEqual([...new URLSearchParams(open.getAttribute("data-href").split("?")[1])].map(([k, v]) => `${k}=${v}`));
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    // go deeper lives in the evidence column for that run, not in the reply (owner, 2026-11-09)
    expect(within(screen.getAllByTestId("turn")[1]).queryByTestId("go-deeper")).toBeNull();
    expect(within(screen.getByTestId("evidence-column")).getByTestId("deeper-open").getAttribute("data-href")).toBe("../delegation-lab/?from=customer-agent&uc=UC1&vertical=airlines&user=emma.hartley");
  });

  test("a Here + go deeper run names the deeper lab in the evidence column (not the reply); off the proxy it says to start it from the Shelf", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    expect(within(screen.getByTestId("turn")).queryByTestId("go-deeper")).toBeNull();
    expect(within(screen.getByTestId("agent-column")).queryByTestId("go-deeper")).toBeNull();
    const deeper = within(screen.getByTestId("evidence-column")).getByTestId("go-deeper");
    expect(deeper.textContent).not.toMatch(/user=/);
    expect(deeper.textContent).toMatch(/Go deeper in delegation-lab/);
    expect(deeper.textContent).toMatch(/Start delegation-lab from the Shelf/);
  });

  test("handoffHref: only under /customer-agent/, only allow-listed apps, only id-shaped values, always relative", () => {
    expect(handoffHref("a2a-lab", "UC2", "banking", "/customer-agent/")).toBe("../a2a-lab/?from=customer-agent&uc=UC2&vertical=banking");
    expect(handoffHref("gateway-suite-lab", "UC-TOOL3", "retail", "/customer-agent/index.html")).toBe("../gateway-suite/?from=customer-agent&uc=UC-TOOL3&vertical=retail");
    expect(handoffHref("a2a-lab", "UC2", "banking", "/")).toBeNull();
    expect(handoffHref("a2a-lab", "UC2", "banking", "/other/customer-agent/")).toBeNull();
    expect(handoffHref("cimd", "UC43", "banking", "/customer-agent/")).toBe("../cimd-lab/?from=customer-agent&uc=UC43&vertical=banking");
    expect(handoffHref("pingfederate", "UC-LOGIN-PF", "banking", "/customer-agent/")).toBe("../pingfederate-lab/?from=customer-agent&uc=UC-LOGIN-PF&vertical=banking"); // owner confirmed 2026-11-09
    expect(handoffHref("id-jag-standalone", "UC40", "banking", "/customer-agent/")).toBe("../id-jag-kit/?from=customer-agent&uc=UC40&vertical=banking");
    expect(handoffHref("muse", "UC48", "banking", "/customer-agent/")).toBe("../muse/?from=customer-agent&uc=UC48&vertical=banking"); // routed 2026-11-09
    expect(handoffHref("pingone-signin", "UC-LOGIN", "banking", "/customer-agent/")).toBe("../pingone-signin-lab/?from=customer-agent&uc=UC-LOGIN&vertical=banking");
    expect(handoffHref("nowhere-lab", "UC1", "banking", "/customer-agent/")).toBeNull(); // not on the list
    expect(handoffHref("a2a-lab", "UC2", "banking", "/customer-agent/", "alex.morgan")).toBe("../a2a-lab/?from=customer-agent&uc=UC2&vertical=banking&user=alex.morgan");
    expect(handoffHref("a2a-lab", "UC2", "banking", "/customer-agent/", "a b&c=d")).toBe("../a2a-lab/?from=customer-agent&uc=UC2&vertical=banking"); // a user that is not an id is left out
    expect(handoffCarry("UC2", "banking", "a b")).toEqual([["from", "customer-agent"], ["uc", "UC2"], ["vertical", "banking"]]);
    expect(handoffCarry("UC2&x", "banking", "alex.morgan")).toBeNull();
    // doubled slashes: the prefix check folds them, and the link still resolves to the other app at the proxy root
    for (const where of ["/customer-agent/", "/customer-agent/index.html", "/customer-agent//", "//customer-agent/", "/customer-agent//index.html"]) {
      const href = handoffHref("a2a-lab", "UC2", "banking", where, "alex.morgan");
      expect(href, where).not.toBeNull();
      expect(new URL(href, `http://lab.example${where}`).pathname, where).toBe("/a2a-lab/");
    }
    expect(handoffHref("__proto__", "UC2", "banking", "/customer-agent/")).toBeNull();
    expect(handoffHref("a2a-lab", "UC2&evil=1", "banking", "/customer-agent/")).toBeNull();
    expect(handoffHref("a2a-lab", "UC2", "//evil.example", "/customer-agent/")).toBeNull();
    for (const p of Object.values(PROXY_PATHS)) expect(p).toMatch(/^\/[a-z0-9-]+\/$/);
    const apps = new Set(Object.values(HANDOFF_DATA.routes).flatMap((r) => [r.app, r.also]).filter(Boolean));
    for (const id of Object.keys(PROXY_PATHS)) expect(apps.has(id), id).toBe(true);
  });

  test("a hand-off with a second app (UC39) offers both: two Open buttons under the proxy, two Shelf lines off it", () => {
    const uc = { id: "UC39", route: { route: "Hand off", app: "agent-kill-switch", also: "agent-registry-demo", basis: "owner decision 2026-11-09" } };
    window.history.replaceState(null, "", "/customer-agent/");
    render(<HandoffCard uc={uc} vertical="banking" userId="alex.morgan" />);
    expect(screen.getByTestId("turn-handoff-say").textContent).toBe("This is handled in agent-kill-switch or agent-registry-demo, its own app.");
    expect(screen.getByTestId("handoff-open").getAttribute("data-href")).toBe("../agent-kill-switch/?from=customer-agent&uc=UC39&vertical=banking&user=alex.morgan");
    expect(screen.getByTestId("handoff-open-also").textContent).toBe("Or open agent-registry-demo");
    expect(screen.getByTestId("handoff-open-also").getAttribute("data-href")).toBe("../agent-registry-demo/?from=customer-agent&uc=UC39&vertical=banking&user=alex.morgan");
    cleanup();
    window.history.replaceState(null, "", "/");
    render(<HandoffCard uc={uc} vertical="banking" userId="alex.morgan" />);
    expect(screen.getByTestId("handoff-open-also-shelf").textContent).toMatch(/Start agent-registry-demo from the Shelf/);
    expect(document.querySelectorAll(".agno a[href], .content a[href]")).toHaveLength(0); // the page itself renders no links (the header's Shelf/Help links are not page content)
  });

  test("the second app is named everywhere the first one is: reasoning, route tag, and the hand-off summary lists rows sharing either app", () => {
    const uc39 = { id: "UC39", title: "Centralized MCP revocation", route: { route: "Hand off", app: "agent-kill-switch", also: "agent-registry-demo", basis: "owner decision 2026-11-09" } };
    const nhi = { id: "UC-NHI2", title: "Registry", route: { route: "Hand off", app: "agent-registry-demo", basis: "named in lab entry" } };
    const other = { id: "UC2.6", title: "A2A generalist mismatch", route: { route: "Hand off", app: "a2a-lab", basis: "named in lab entry" } };
    expect(HANDOFF_WHY(uc39)[1]).toBe("It can open agent-kill-switch or agent-registry-demo (routing table: owner decision 2026-11-09)");
    expect(HANDOFF_WHY(nhi)[1]).toBe("Its home is agent-registry-demo (routing table: named in lab entry)");
    render(<RouteTag u={uc39} />);
    expect(screen.getByTestId("route-tag").textContent).toBe("Opens agent-kill-switch or agent-registry-demo");
    cleanup();
    const catalog = { tracks: [{ usecases: [uc39, nhi, other] }] };
    render(<HandoffSummary uc={nhi} catalog={catalog} vertical="banking" />);
    const listed = (el) => [...el.querySelectorAll(".evsum__list li .mono")].map((s) => s.textContent);
    expect(listed(screen.getByTestId("handoff-summary"))).toEqual(["UC39", "UC-NHI2"]);
    cleanup();
    render(<HandoffSummary uc={uc39} catalog={catalog} vertical="banking" />);
    expect(screen.getByTestId("handoff-summary").textContent).toMatch(/hands to agent-kill-switch or agent-registry-demo/);
    expect(listed(screen.getByTestId("handoff-summary"))).toEqual(["UC39", "UC-NHI2"]);
  });
});

describe("the llama.cpp brain (Step 2)", () => {
  const UP = { configured: true, available: true, label: "llama.cpp at http://host.docker.internal:8090", reason: null, message: null };
  const picks = () => A.calls.filter((c) => c.method === "POST" && c.path === "/api/brain/pick");
  const useLlama = (routing = "fallback") => window.localStorage.setItem(`cal.qc.${workspaceId()}`, JSON.stringify({ brain: "llama", routing }));
  const typeAndSend = async (u, text) => { await u.type(screen.getByTestId("composer-input"), text); await u.click(screen.getByTestId("composer-send")); };

  test("not configured: the llama.cpp option is offered but disabled, and Scripted stays the brain", async () => {
    await boot();
    const opt = [...screen.getByTestId("brain-select").options].find((o) => o.value === "llama");
    expect(opt.disabled).toBe(true);
    expect(opt.textContent).toBe("llama.cpp · not configured");
    expect(screen.getByTestId("brain-select").value).toBe("scripted");
  });

  test("llama.cpp picks the id, the engine runs it, and the reasoning says which brain chose", async () => {
    useLlama();
    await boot({ brain: UP, pick: () => ({ ok: true, uc: "UC1", ms: 700 }) });
    expect(screen.getByTestId("brain-select").value).toBe("llama");
    const u = userEvent.setup();
    await typeAndSend(u, "how much money do I have");
    await waitFor(() => expect(posts("UC1")).toHaveLength(1));
    expect(picks()[0].body).toEqual({ vertical: "airlines", text: "how much money do I have" });
    expect(posts("UC1")[0].body).toEqual({ vertical: "airlines", persona: "standard", said: "how much money do I have", brain: "llama" });
    await screen.findByTestId("turn-answer");
    onlyReply(screen.getByTestId("turn"));
    expect(screen.getByTestId("evidence-why").textContent).toMatch(/llama\.cpp picked UC1 Delegated access \(consent only\) from this vertical's list/);
  });

  test("model down with Routing = Fallback: the agent says it is unavailable and the Scripted brain answers", async () => {
    useLlama("fallback");
    await boot({ brain: { ...UP, available: false, reason: "unreachable", message: "The local model did not answer. Is llama.cpp running?" }, pick: () => ({ ok: false, reason: "unreachable", message: "The local model did not answer. Is llama.cpp running?" }) });
    const u = userEvent.setup();
    await typeAndSend(u, "show my itinerary");
    await waitFor(() => expect(posts("UC1")).toHaveLength(1));
    expect(posts("UC1")[0].body.brain).toBe("scripted"); // the brain actually used after the fallback
    await screen.findByTestId("turn-answer");
    onlyReply(screen.getByTestId("turn"));
    expect(screen.getByTestId("evidence-why").textContent).toMatch(/llama\.cpp brain unavailable: The local model did not answer\. Is llama\.cpp running\? Used the Scripted brain instead\./);
    expect(screen.getByTestId("evidence-why").textContent).toMatch(/Matched your words to UC1/);
  });

  test("model down with Routing = LLM only: it says so and nothing runs", async () => {
    useLlama("llm-only");
    await boot({ brain: UP, pick: () => ({ ok: false, reason: "timeout", message: "The local model took too long to answer." }) });
    const u = userEvent.setup();
    await typeAndSend(u, "show my itinerary");
    await screen.findByTestId("turn-nomatch");
    expect(screen.getByTestId("turn-brain-note").textContent).toBe("llama.cpp brain unavailable: The local model took too long to answer. Routing is LLM only, so nothing ran.");
    expect(A.calls.filter((c) => c.method === "POST" && c.path.startsWith("/api/run/"))).toHaveLength(0);
  });

  test("an id that is not on this vertical's list never runs, even if the server let it through; hostile text is shown as text", async () => {
    useLlama();
    await boot({ brain: UP, pick: () => ({ ok: true, uc: "UC999" }) });
    const u = userEvent.setup();
    await typeAndSend(u, "<img src=x onerror=alert(1)>");
    await screen.findByTestId("turn-nomatch");
    expect(A.calls.filter((c) => c.method === "POST" && c.path.startsWith("/api/run/"))).toHaveLength(0);
    expect(screen.getAllByTestId("turn-said").pop().textContent).toBe("<img src=x onerror=alert(1)>");
    expect(document.querySelector("img[src='x']")).toBeNull();
  });

  test("the model is checked only once llama.cpp is picked; Reset during a pick drops it and nothing runs", async () => {
    await boot({ brain: UP });
    expect(A.calls.filter((c) => c.path === "/api/brain").map((c) => c.url)).toEqual(["/api/brain"]);
    cleanup(); window.localStorage.clear();
    useLlama();
    let release;
    await boot({ brain: UP, pick: () => new Promise(() => {}) });
    expect(A.calls.some((c) => c.url === "/api/brain?check=1")).toBe(true);
    const fn = A;
    const slow = (url, opts) => (String(url).startsWith("/api/brain/pick") ? new Promise((r) => { release = () => r({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, uc: "UC1" }) }); fn(url, opts); }) : fn(url, opts));
    vi.stubGlobal("fetch", slow);
    const u = userEvent.setup();
    await typeAndSend(u, "how much money do I have");
    await waitFor(() => expect(screen.getByTestId("agent-status").textContent).toBe("Running"));
    await u.click(screen.getByTestId("reset"));
    await waitFor(() => expect(screen.getByTestId("agent-status").textContent).not.toBe("Running"));
    release();
    await new Promise((r) => setTimeout(r, 50));
    expect(fn.calls.filter((c) => c.method === "POST" && c.path.startsWith("/api/run/"))).toHaveLength(0);
    expect(screen.queryAllByTestId("turn")).toHaveLength(0);
  });

  test("Quick Config: llama.cpp and Routing are selectable when configured; Routing is locked while the brain is Scripted", async () => {
    await boot({ brain: UP });
    const u = userEvent.setup();
    await u.click(screen.getByTestId("qc-open"));
    expect(screen.getByTestId("qc-routing-llm").disabled).toBe(true);
    expect(screen.getByTestId("qc-brain-state").textContent).toMatch(/answered/);
    await u.click(screen.getByTestId("qc-brain-llama"));
    expect(screen.getByTestId("qc-brain-llama").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("qc-routing-llm").disabled).toBe(false);
    await u.click(screen.getByTestId("qc-routing-llm"));
    expect(JSON.parse(window.localStorage.getItem(`cal.qc.${workspaceId()}`))).toMatchObject({ brain: "llama", routing: "llm-only" });
  });
});

describe("Agent to agent page (owner, 2026-11-09: keep it)", () => {
  test("typing UC2's chip runs it here: the Agent to agent tab appears, #page-a2a shows UC2's delegation hops, and Go deeper points at a2a-lab", async () => {
    window.history.replaceState(null, "", "/customer-agent/");
    const kinds = ["sign-in", "actor-token", "consent", "a2a-exchange-1", "actor-token", "a2a-exchange-2", "a2a-agent-card", "a2a-protocol-message", "gateway-check", "authorize-decision", "tool-dispatched"];
    const json = (status, body) => Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
    await boot({ runAnswer: (id) => { const b = runBody(decodeURIComponent(id)); b.run.hops = kinds.map((kind, i) => ({ ...b.run.hops[0], n: i + 1, kind, label: kind })); return json(200, b); } });
    expect(screen.queryByTestId("nav-page-a2a")).toBeNull();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "hand off to a specialist");
    await u.click(screen.getByTestId("composer-send"));
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    expect(turn.getAttribute("data-status")).toBe("done");
    expect(within(turn).queryByTestId("handoff-card")).toBeNull();
    expect(posts("UC2")).toHaveLength(1);
    expect(within(turn).queryByTestId("go-deeper")).toBeNull();
    const ev = screen.getByTestId("evidence-column");
    expect(within(ev).getByTestId("go-deeper").textContent).toMatch(/Go deeper in a2a-lab/);
    expect(within(ev).getByTestId("deeper-open").getAttribute("data-href")).toBe("../a2a-lab/?from=customer-agent&uc=UC2&vertical=airlines&user=emma.hartley");
    expect(screen.getByTestId("nav-page-a2a").textContent).toBe("Agent to agent"); // the page's entry under More pages
    await u.selectOptions(screen.getByTestId("nav-more"), "page-a2a");
    expect(window.location.hash).toBe("#page-a2a");
    const page = await screen.findByTestId("extra-a2a");
    expect(within(page).getByRole("heading", { level: 2 }).textContent).toBe("Agent to agent");
    expect(page.textContent).toMatch(/Opened by UC2: A2A delegation/);
    expect(page.textContent).toMatch(/agent-card, delegation and trust hops/);
    expect(page.textContent).toMatch(/PERMIT/);
    expect(page.textContent).toMatch(/Hops for this page \(4\)/);
    for (const k of ["a2a-exchange-1", "a2a-exchange-2", "a2a-agent-card", "a2a-protocol-message"]) expect(page.textContent).toMatch(k);
    for (const k of ["gateway-check", "tool-dispatched", "consent"]) expect(page.textContent).not.toMatch(k);
  });

  test("#page-a2a shows the label, what it is, the outcome and only the delegation hops of the run", () => {
    const hops = ["sign-in", "actor-token", "consent", "a2a-exchange-1", "actor-token", "a2a-exchange-2", "gateway-check", "authorize-decision", "tool-dispatched"]
      .map((kind, i) => ({ ...runBody().run.hops[0], n: i + 1, kind, label: kind }));
    const uc = { id: "UC2", title: "A2A delegation", trigger: { type: "chip", text: "hand off to a specialist" }, linkOut: null };
    render(<ExtraPage opens="a2a" entry={{ uc, run: { ...runBody("UC2").run, hops } }} />);
    const page = screen.getByTestId("extra-a2a");
    expect(within(page).getByRole("heading", { level: 2 }).textContent).toBe("Agent to agent");
    expect(page.textContent).toMatch(/Opened by UC2: A2A delegation/);
    expect(page.textContent).toMatch(/agent-card, delegation and trust hops/);
    expect(page.textContent).toMatch(/PERMIT/);
    expect(page.textContent).toMatch(/Hops for this page \(2\)/);
    expect(page.textContent).toMatch(/a2a-exchange-1/);
    expect(page.textContent).toMatch(/a2a-exchange-2/);
    expect(page.textContent).not.toMatch(/gateway-check/);
  });
});

describe("evidence views, Quick Config and the full-page diagrams", () => {
  test("the evidence column defaults to Sequence; the Tokens tab shows the run's MOCK tokens raw and labelled", async () => {
    await boot();
    const u = userEvent.setup();
    expect(screen.getAllByTestId(/^evtab-/).map((b) => b.textContent)).toEqual(["Sequence", "Movie reel", "Topology", "Tokens"]);
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    expect(screen.getByTestId("sequence-view")).toBeTruthy();
    await u.click(screen.getByTestId("evtab-tokens"));
    const tok = screen.getByTestId("evidence-tokens");
    expect(tok.textContent).toMatch(/MOCK token/);
    expect(within(tok).getByTestId("token-raw").textContent).toBe(RAW);
    await u.click(screen.getByTestId("evtab-reel"));
    expect(screen.getByTestId("movie-reel")).toBeTruthy();
  });

  test("Quick Config: Mock | Real (409 with the reason), brain Scripted only, one diagram embedded at a time, text size, presenter; saved per workspace", async () => {
    const view = await boot();
    const u = userEvent.setup();
    await u.click(screen.getByTestId("qc-open"));
    expect(screen.getByTestId("qc-open").getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByTestId("evidence-column")).toBeNull();
    expect(screen.getByTestId("qc-brain-scripted").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("qc-brain-llama").disabled).toBe(true);
    await waitFor(() => expect(screen.getByTestId("qc-mode-real").disabled).toBe(true));
    expect(screen.getByTestId("qc-mode-real").getAttribute("title")).toMatch(/^Real is not configured: fill PINGONE_/);
    expect(screen.getByTestId("qc-mode-mock").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("qc-sequence-embedded").getAttribute("aria-pressed")).toBe("true");
    await u.click(screen.getByTestId("qc-reel-embedded"));
    expect(screen.getByTestId("qc-reel-embedded").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("qc-sequence-off").getAttribute("aria-pressed")).toBe("true");
    await u.click(screen.getByTestId("qc-tokens-off"));
    await u.click(screen.getByTestId("qc-text-up"));
    expect(document.querySelector(".app").getAttribute("data-text")).toBe("115");
    await u.click(screen.getByTestId("qc-presenter-on"));
    expect(screen.getByTestId("presenter").getAttribute("aria-pressed")).toBe("true");
    await u.click(screen.getByTestId("qc-presenter-off"));
    const saved = JSON.parse(window.localStorage.getItem(`cal.qc.${workspaceId()}`));
    expect(saved).toMatchObject({ views: { sequence: "off", reel: "embedded", topology: "off", tokens: "off" }, tab: "reel", text: 115 });
    await u.click(screen.getByTestId("qc-close"));
    expect(screen.getAllByTestId(/^evtab-/).map((b) => b.textContent)).toEqual(["Sequence", "Movie reel", "Topology"]);
    expect(screen.getByTestId("evtab-reel").getAttribute("aria-pressed")).toBe("true");
    view.unmount();
    await boot();
    expect(screen.getByTestId("evtab-reel").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".app").getAttribute("data-text")).toBe("115");
  });

  test("a tab click on a diagram embeds it (the same one-at-a-time rule), and a broken or blocked store falls back to the defaults", async () => {
    window.localStorage.setItem(`cal.qc.${workspaceId()}`, "{not json");
    await boot();
    expect(screen.getByTestId("evtab-sequence").getAttribute("aria-pressed")).toBe("true");
    const u = userEvent.setup();
    await u.click(screen.getByTestId("evtab-topology"));
    expect(JSON.parse(window.localStorage.getItem(`cal.qc.${workspaceId()}`)).views).toEqual({ sequence: "off", reel: "off", topology: "embedded", tokens: "embedded" });
    cleanup();
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await boot();
    expect(screen.getByTestId("evtab-sequence").getAttribute("aria-pressed")).toBe("true");
  });

  test("#sequence is a full page: no chat, a Back to chat button, a slim list of runnable use cases, the big diagram and the step detail below", async () => {
    window.location.hash = "#sequence";
    A = api(); vi.stubGlobal("fetch", A);
    render(<App />);
    await screen.findByTestId("uc-UC1");
    const u = userEvent.setup();
    await screen.findByTestId("page-sequence");
    expect(screen.queryByTestId("agent-column")).toBeNull();
    expect(screen.getByTestId("nav-agent").getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("full-empty")).toBeTruthy();
    await u.type(screen.getByTestId("search"), "inspector");
    expect(screen.queryByTestId("uc-UC-LEARN2")).toBeNull(); // guided: no diagram here
    await u.clear(screen.getByTestId("search"));
    await u.click(screen.getByTestId("uc-UC1"));
    await screen.findByTestId("sequence-view");
    expect(posts("UC1")).toHaveLength(1);
    expect(screen.getByTestId("full-outcome").textContent).toBe("PERMIT");
    fireEvent.click(screen.getByTestId("row-2"));
    expect(screen.getByTestId("step-detail")).toBeTruthy();
    await u.click(screen.getByTestId("full-tab-reel"));
    expect(window.location.hash).toBe("#reel");
    expect(screen.getByTestId("movie-reel")).toBeTruthy();
    await u.click(screen.getByTestId("back-to-chat"));
    expect(window.location.hash).toBe("#agent");
    expect(screen.getByTestId("agent-column")).toBeTruthy();
  });
});

describe("quickConfig rules", () => {
  test("embedding a diagram moves the embedded one to Off; Tokens embed alongside; a stored value out of range is ignored", () => {
    let c = cleanConfig(null);
    expect(c).toEqual({ ...DEFAULTS, views: { ...DEFAULTS.views } });
    c = setView(c, "topology", "embedded");
    expect(c.views).toEqual({ sequence: "off", reel: "off", topology: "embedded", tokens: "embedded" });
    expect(c.tab).toBe("topology");
    c = setView(c, "topology", "off");
    expect(c.tab).toBe("tokens");
    c = chooseTab(c, "reel");
    expect(c.views.reel).toBe("embedded");
    expect(cleanConfig({ views: { sequence: "embedded", reel: "embedded", tokens: "popout", __proto__: { x: 1 } }, tab: "evil", text: 999, presenter: "yes" }))
      .toEqual({ ...DEFAULTS, views: { sequence: "embedded", reel: "off", topology: "off", tokens: "embedded" } });
  });
});

describe("resume after a hand-off", () => {
  test("Back from a2a-lab restores the chat (words and outcomes, not the run), adds a note, selects the use case and cleans the address bar", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await within(await screen.findByTestId("turn")).findByTestId("turn-answer");
    await pickPrompt(u, "UC2.6");
    await waitFor(() => expect(screen.getAllByTestId("turn")).toHaveLength(2));
    const stored = window.sessionStorage.getItem(`cal.resume.${workspaceId()}`);
    expect(stored).not.toMatch(/eyJ|"hops"|"tokens"|"raw"/);
    expect(JSON.parse(stored).turns.map((t) => [t.ucId, t.status, t.outcome])).toEqual([["UC1", "done", "PERMIT"], ["UC2.6", "handoff", undefined]]);
    cleanup(); // the tab goes to the other app ...
    window.history.replaceState(null, "", "/?returned=a2a-lab&uc=UC2.6"); // ... and comes Back
    await boot();
    const turns = screen.getAllByTestId("turn");
    expect(turns).toHaveLength(2);
    expect(within(turns[0]).getByTestId("turn-said").textContent).toBe("show my itinerary");
    expect(within(turns[0]).getByTestId("turn-restored").textContent).toMatch(/From before you left: PERMIT\. The evidence is not kept: run it again to see it\./);
    expect(within(turns[0]).queryByTestId("turn-tokens")).toBeNull();
    expect(within(turns[1]).getByTestId("handoff-card")).toBeTruthy();
    expect(screen.getByTestId("turn-note").textContent).toBe("Back from a2a-lab (UC2.6)");
    expect(window.location.search).toBe("");
    expect(screen.getByTestId("uc-UC2.6").getAttribute("aria-pressed")).toBe("true");
    expect(A.calls.filter((c) => c.method === "POST" && c.path.startsWith("/api/run/"))).toHaveLength(0); // nothing re-ran by itself
  });

  test("a plain reload starts fresh; a second Back for the same return adds no second note", async () => {
    await boot();
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    cleanup(); await boot(); // plain reload: no ?returned
    expect(screen.queryAllByTestId("turn")).toHaveLength(0);
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    for (let i = 0; i < 2; i++) { cleanup(); window.history.replaceState(null, "", "/?returned=a2a-lab&uc=UC1"); await boot(); }
    expect(screen.getAllByTestId("turn")).toHaveLength(1);
    expect(screen.getAllByTestId("turn-note")).toHaveLength(1);
  });

  test("an unknown returned app restores nothing and adds no note; Reset clears the stored chat", async () => {
    await boot();
    const u0 = userEvent.setup();
    await pickPrompt(u0, "UC1");
    await screen.findByTestId("turn-answer");
    cleanup();
    window.history.replaceState(null, "", "/?returned=evil-app&uc=UC1");
    await boot();
    expect(screen.queryByTestId("turn-note")).toBeNull();
    expect(screen.queryAllByTestId("turn")).toHaveLength(0);
    expect(window.location.search).toBe("");
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    await u.click(screen.getByTestId("reset"));
    await waitFor(() => expect(JSON.parse(window.sessionStorage.getItem(`cal.resume.${workspaceId()}`)).turns).toEqual([]));
  });
});

describe("a chat turn is the message and one reply (owner, 2026-11-09)", () => {
  // Hop shapes as server/src/flow.js builds them: the agent-reply hop carries the reply, a tool-refused hop names who refused and why.
  const base = () => runBody().run.hops;
  const hopOf = (n, kind, status, body, verdict = "ok") => ({ ...base()[0], n, kind, label: kind, verdict, response: { status, body } });
  const answer = (over) => (id) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(runBody(id, over(id))) });
  const UC6 = { ...HANDOFF_UC, id: "UC6", title: "Transfer over the limit", trigger: { type: "chip", text: "transfer $2500 from checking to savings" }, expectedOutcome: "DENY", needs: ["authz"], route: { route: "Here + go deeper", app: "mock-authorize", basis: "matches lab description" } };
  const P6 = { uc: "UC6", text: "transfer $2500 from checking to savings", title: UC6.title, track: "controls", expectedOutcome: "DENY", route: "Here + go deeper" };

  test("PERMIT (UC1 show my itinerary): the reply is the agent's answer from the run, labelled Agent", async () => {
    // The sentence server/src/flow.js produces for UC1 in banking, standard persona (server/test/replies.test.js pins it).
    const reply = "Your checking balance is $4,250.00, and your savings balance is $12,800.00.";
    await boot({ runAnswer: answer(() => ({ hops: [...base(), hopOf(5, "agent-reply", 200, { reply })] })) });
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "show my itinerary{Enter}");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-who").textContent).toBe("Agent");
    expect(within(turn).getByTestId("turn-answer-text").textContent).toBe(reply);
    expect(within(turn).getByTestId("turn-outcome").textContent).toBe("PERMIT");
    expect(within(turn).queryByTestId("go-deeper")).toBeNull();
    expect(within(screen.getByTestId("evidence-column")).getByTestId("go-deeper")).toBeTruthy();
    expect(screen.getByTestId("evidence-count").textContent).toMatch(/^UC1 · 5 hops/);
  });

  test("DENY (UC6 transfer $2500): the reply is Authorize's refusal in plain words, with the run's own reason and amount", async () => {
    const refusal = { dispatched: false, refused_by: "authorize", outcome: "DENY", reason: "amount 2500 is in the DENY band (lab-invented threshold 2000)" };
    await boot({ extraUc: [UC6], prompts: [...PROMPTS, P6], runAnswer: answer(() => ({ outcome: "DENY", hops: [...base().slice(0, 3), hopOf(4, "authorize-decision", 403, { decision: "DENY" }, "deny"), hopOf(5, "tool-refused", 403, refusal, "deny")] })) });
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "transfer $2500 from checking to savings{Enter}");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    expect(posts("UC6")).toHaveLength(1);
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-who").textContent).toBe("Authorize");
    expect(within(turn).getByTestId("turn-answer-text").textContent).toBe("Authorize refused this request (HTTP 403): amount 2500 is in the DENY band (lab-invented threshold 2000). Nothing was sent to the tool.");
    expect(within(turn).getByTestId("turn-outcome").textContent).toBe("DENY");
    expect(screen.getByTestId("agent-status").textContent).toBe("Done");
    expect(screen.getByTestId("evidence-why").textContent).toMatch(/Matched your words to UC6/);
  });

  test("a gateway refusal (UC5 wrong scope) is labelled Gateway and says why in plain words", async () => {
    const refusal = { dispatched: false, refused_by: "gateway", outcome: "DENY_403", reason: "insufficient_scope" };
    await boot({ runAnswer: answer(() => ({ outcome: "DENY_403", hops: [...base().slice(0, 3), hopOf(4, "tool-refused", 403, refusal, "deny")] })) });
    const u = userEvent.setup();
    await pickPrompt(u, "UC5");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-who").textContent).toBe("Gateway");
    expect(within(turn).getByTestId("turn-answer-text").textContent).toBe("The gateway refused this request (HTTP 403): the token does not carry the scope this tool needs. Nothing was sent to the tool.");
    expect(within(turn).getByTestId("turn-outcome").textContent).toBe("DENY_403");
  });

  test("a step-up turn keeps its approval card (the hold the customer must act on) and its See evidence control, nothing else", async () => {
    await boot({ runAnswer: answer(() => ({ outcome: "STEP_UP", hops: [...base().slice(0, 3), hopOf(4, "tool-held", 202, { dispatched: false, waiting_for: "STEP_UP", proposed: "I'm ready to move $600 from checking to savings." }, "held")] })) });
    const u = userEvent.setup();
    await pickPrompt(u, "UC7");
    const turn = await screen.findByTestId("turn");
    const card = await within(turn).findByTestId("turn-approval");
    onlyReply(turn);
    expect(within(turn).getByTestId("turn-who").textContent).toBe("Authorize");
    expect(card.textContent).toMatch(/^STEP_UP Step-up needed/);
    expect(within(card).getByTestId("turn-approval-say").textContent).toBe("I'm ready to move $600 from checking to savings.");
    expect(within(turn).queryByTestId("go-deeper")).toBeNull();
    expect(within(turn).getAllByRole("button").map((b) => b.textContent)).toEqual(["See evidence →"]);
  });

  // The sentences server/src/flow.js produces for these use cases in banking, standard persona (server/test/replies.test.js pins them).
  const REAL = {
    UC1: "Your checking balance is $4,250.00, and your savings balance is $12,800.00.",
    UC33: "Your mortgage balance is $312,450.00 at 5.25% fixed. Your next payment of $1,985.00 is due December 1.",
    UC2: "Your portfolio is worth $86,300.00, up 2.4% this month, split 60% stocks, 30% bonds and 10% cash.",
  };
  const UC33 = { ...HANDOFF_UC, id: "UC33", title: "Show mortgage", trigger: { type: "chip", text: "show my mortgage" }, route: { route: "Here", app: null, basis: null } };
  const P33 = { uc: "UC33", text: "show my mortgage", title: "Show mortgage", track: "foundations", expectedOutcome: "PERMIT", route: "Here" };

  test("balance, mortgage, portfolio and the held $600 transfer read as real sentences with amounts; nothing in the chat says mock result of", async () => {
    const held = { dispatched: false, waiting_for: "STEP_UP", proposed: "I'm ready to move $600 from checking to savings." };
    await boot({ extraUc: [UC33], prompts: [...PROMPTS, P33], runAnswer: answer((id) => {
      const uc = decodeURIComponent(id);
      if (uc === "UC7") return { outcome: "STEP_UP", hops: [...base().slice(0, 3), hopOf(4, "tool-held", 202, held, "held")] };
      return { hops: [...base(), hopOf(5, "agent-reply", 200, { reply: REAL[uc] })] };
    }) });
    const u = userEvent.setup();
    for (const [text, n] of [["show my itinerary", 1], ["show my mortgage", 2], ["hand off to a specialist", 3], ["refund $600 for my cancelled flight", 4]]) {
      await u.type(screen.getByTestId("composer-input"), `${text}{Enter}`);
      await waitFor(() => expect(screen.getAllByTestId("turn")).toHaveLength(n));
      await waitFor(() => expect(screen.getAllByTestId("turn")[n - 1].getAttribute("data-status")).toBe("done"));
    }
    const turns = screen.getAllByTestId("turn");
    expect(within(turns[0]).getByTestId("turn-answer-text").textContent).toBe(REAL.UC1);
    expect(within(turns[1]).getByTestId("turn-answer-text").textContent).toBe(REAL.UC33);
    expect(within(turns[2]).getByTestId("turn-answer-text").textContent).toBe(REAL.UC2);
    expect(within(turns[3]).getByTestId("turn-approval-say").textContent).toMatch(/\$600 from checking to savings/);
    for (const t of turns) { onlyReply(t); expect(within(t).queryByTestId("go-deeper")).toBeNull(); expect(within(t).queryByTestId("uc-panel")).toBeNull(); }
    const chat = screen.getByTestId("agent-column").textContent;
    expect(chat).not.toMatch(/mock result of|Here is what I found|\(synthetic\)/);
  });

  test("the use case panel (inputs, persona, Run, raw result) sits in the evidence column, not the chat, and its Run still works", async () => {
    await boot();
    const u = userEvent.setup();
    await u.click(screen.getByTestId("uc-UC1"));
    const ev = screen.getByTestId("evidence-column");
    const panel = within(ev).getByTestId("uc-panel");
    expect(panel.tagName).toBe("DETAILS");
    expect(panel.querySelector("summary").textContent).toBe("Use case UC1: inputs, persona, Run and the raw result");
    expect(within(screen.getByTestId("agent-column")).queryByTestId("uc-panel")).toBeNull();
    expect(within(screen.getByTestId("agent-column")).queryByTestId("run-panel")).toBeNull();
    for (const id of ["run-title", "lab-inputs", "persona", "run"]) expect(within(panel).getByTestId(id)).toBeTruthy();
    // What to type and the input stay in the chat column
    expect(within(screen.getByTestId("agent-column")).getByTestId("what-to-type")).toBeTruthy();
    expect(within(screen.getByTestId("agent-column")).getByTestId("composer-input")).toBeTruthy();
    await u.click(within(panel).getByTestId("run"));
    expect(await within(panel).findByTestId("result")).toBeTruthy();
    expect(posts("UC1")).toHaveLength(1);
    // the panel follows into the hand-off summary too: a Hand off use case keeps its panel below the summary
    await u.click(screen.getByTestId("uc-UC2.6"));
    expect(within(screen.getByTestId("evidence-column")).getByTestId("handoff-summary")).toBeTruthy();
    expect(within(screen.getByTestId("evidence-column")).getByTestId("uc-panel")).toBeTruthy();
  });

  test("a hand-off turn (UC2.6, UC2 runs here since #24) is one line plus the Open button and Preview here", async () => {
    window.history.replaceState(null, "", "/customer-agent/");
    await boot();
    const u = userEvent.setup();
    await u.type(screen.getByTestId("composer-input"), "simulate an agent identity mismatch{Enter}");
    const turn = await screen.findByTestId("turn");
    onlyReply(turn);
    const reply = within(turn).getByTestId("turn-reply");
    expect([...reply.querySelectorAll("p")].map((x) => x.textContent)).toEqual(["Agent", "This is handled in a2a-lab, its own app."]);
    expect(within(turn).getAllByRole("button").map((b) => b.textContent)).toEqual(["Open a2a-lab", "Preview here (mock)"]);
    expect(screen.getByTestId("handoff-why").textContent).toMatch(/Its home is a2a-lab \(routing table: named in lab entry\)/);
  });
});

// ---- the shared agent-run columns (owner 2026-11-28: every agent demo has the same agent interface) ----------------------------------------------
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decisionOf } from "./components/EvidenceColumn";
import { promptsOf, sharedTurn } from "./components/AgentColumn";
import { runKeyOf } from "./lib";

describe("agent-run: the default tab and everything the lab had", () => {
  test("'Agent run' is the first tab and the one that opens on load; every old tab still opens; #agent comes back", async () => {
    await boot();
    const tabs = within(screen.getByTestId("nav")).getAllByRole("tab");
    expect(tabs[0].textContent).toBe("Agent run");
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("agent-column")).toBeTruthy();
    const u = userEvent.setup();
    for (const id of ["runs", "diagram", "talk"]) {
      await u.click(screen.getByTestId(`nav-${id}`));
      expect(screen.getByTestId(`nav-${id}`).getAttribute("aria-selected")).toBe("true");
      expect(screen.queryByTestId("agent-column")).toBeNull();
    }
    await u.click(screen.getByTestId("nav-agent"));
    expect(screen.getByTestId("agent-column")).toBeTruthy();
    expect(window.location.hash).toBe("#agent");
  });

  test("the columns are the shared ones: the header, the picker dock and the composer are in one dock; the starter card shows before the first run", async () => {
    await boot();
    const dock = document.querySelector(".agentcol__dock");
    expect(dock).not.toBeNull();
    for (const id of ["what-to-type", "composer-input"]) expect(dock.contains(screen.getByTestId(id))).toBe(true);
    expect(screen.getByTestId("evidence-starter")).toBeTruthy();
    expect(screen.getByTestId("sequence-starter").textContent).toMatch(/The sequence diagram draws here/);
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    expect(screen.queryByTestId("evidence-starter")).toBeNull();
  });

  test("a reply carries what every agent has: a Copy button, the governance line (a mock run says it was a simulated check), and no spinner once it is answered", async () => {
    const checked = (id) => { const r = runBody(id); const hops = r.run.hops.map((h, i) => (i === 3 ? { ...h, kind: "authorize-decision", verdict: "ok", mock: true } : h)); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(runBody(id, { hops })) }); };
    await boot({ runAnswer: checked });
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    expect(within(turn).getByRole("button", { name: "Copy reply" })).toBeTruthy();
    expect(within(turn).getByTestId("turn-governance").textContent).toMatch(/Simulated check \(mock gateway and policy\): PERMIT/);
    expect(within(turn).queryByTestId("turn-running")).toBeNull();
    expect(screen.getByTestId("now-line").textContent).toMatch(/steps? ran/);
  });

  test("Up arrow in the composer walks the prompts typed or picked from What to type, not the synthetic 'Run UC (picked from the list)' lines", async () => {
    await boot();
    const u = userEvent.setup();
    await u.click(await screen.findByTestId("mode-modal-ok")); // the modal owns the keyboard while it is open
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    await u.click(screen.getByTestId("uc-UC5")); // a list pick selects the use case; the Run button makes the synthetic turn
    await u.click(await screen.findByTestId("run"));
    await waitFor(() => expect(screen.getAllByTestId("turn")).toHaveLength(2));
    const input = screen.getByTestId("composer-input");
    await u.click(input);
    await u.keyboard("{ArrowUp}");
    expect(input.value).toBe("show my itinerary");
    await u.keyboard("{ArrowUp}");
    expect(input.value).toBe("show my itinerary"); // the synthetic turn is not in the walk
    expect(promptsOf([{ id: 1, said: "a", how: "scripted" }, { id: 2, said: "Run UC1 (picked from the list)", how: "picked" }, { id: 3, status: "note", said: "Back from x" }])).toEqual(["a"]);
  });

  test("a note turn carries no visitor words into the shared column (it would count as a sent prompt)", () => {
    expect(sharedTurn({ id: 4, status: "note", said: "Back from a2a-lab (UC2.6)" }).you).toBeUndefined();
    expect(sharedTurn({ id: 5, said: "hi", status: "running" })).toMatchObject({ you: "hi", working: true });
  });
});

describe("agent-run: a hold the lab simulates is the end of the run, and the banner never over-claims", () => {
  test("a step-up run is complete (Replay and Save are available) and the banner says WAITING FOR APPROVAL", async () => {
    await boot({ runAnswer: (id) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(runBody(id, { outcome: "STEP_UP", hops: [...runBody().run.hops.slice(0, 3), { ...runBody().run.hops[3], verdict: "held" }] })) }) });
    const u = userEvent.setup();
    await pickPrompt(u, "UC7");
    await screen.findByTestId("turn-approval");
    expect(screen.getByTestId("verdict-banner").textContent).toMatch(/WAITING FOR APPROVAL/);
    expect(screen.getByTestId("replay-run").getAttribute("aria-disabled")).toBeNull();
    expect(screen.getByTestId("save-run").getAttribute("aria-disabled")).toBeNull();
  });

  test("decisionOf: only outcomes the lab can name are ALLOWED / REFUSED / WAITING; a guided page, an identity-provider-only run or an unknown outcome never reads ALLOWED", () => {
    const o = (outcome, extra = {}) => decisionOf({ outcome, ...extra }, "t").outcome;
    expect(o("PERMIT")).toBe("PERMIT");
    expect(o("REAL_PERMIT")).toBe("PERMIT");
    expect(o("DENY_403")).toBe("DENY");
    expect(o("PERMIT_THEN_DENY")).toBe("DENY");
    expect(["STEP_UP", "HITL_REQUIRED", "CIBA", "REAL_HOLD"].map((x) => o(x))).toEqual(["HOLD", "HOLD", "HOLD", "HOLD"]);
    expect(o("REAL_DENY")).toBe("DENY");              // a Real refusal reads REFUSED like the Mock one
    expect(o("DELEGATE_AND_EXECUTE")).toBe("PERMIT"); // an agent-to-agent success
    expect(decisionOf({ outcome: "PERMIT", realGate: { real: false, reason: "x" } }, "t").text).toMatch(/^Ran on the Mock engine \(Real mode/); // Mock in Real mode says so (rule 19)
    expect(decisionOf({ outcome: "PERMIT", realGate: { real: true } }, "t").text).toBe("t");
    expect(o("LIVE_OK")).toBe("LIVE_OK"); // identity provider only: its own word, on a neutral card
    expect(o("REAL_ERROR")).toBe("REAL_ERROR");
    expect(decisionOf({ outcome: "GUIDED_LEARNING", kind: "guided" }, "t")).toBeNull();
    expect(decisionOf(null, "t")).toBeNull();
    expect(decisionOf({ outcome: "PERMIT" }, "x".repeat(500)).text).toHaveLength(200);
  });
});

describe("agent-run: a run plays hop by hop only when it has just arrived", () => {
  beforeEach(() => { vi.stubEnv("MODE", "development"); vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  const total = () => Number(screen.getByTestId("evidence-count").textContent.match(/· (\d+) hops/)?.[1] ?? 0);

  test("the run just received fills in one hop at a time; picking it again from the list, or closing Quick Config, shows it at once", async () => {
    await boot();
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const all = runBody().run.hops.length;
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    expect(total()).toBeLessThan(all); // still arriving
    await act(async () => { vi.advanceTimersByTime(650 * (all + 2)); });
    expect(total()).toBe(all);
    // another use case, then back to the first from the sidebar: nothing replays
    await u.click(screen.getByTestId("uc-UC5"));
    await act(async () => { vi.advanceTimersByTime(650 * (all + 2)); });
    await u.click(screen.getByTestId("uc-UC1"));
    expect(total()).toBe(all);
    expect(screen.getByTestId("replay-run").getAttribute("aria-disabled")).toBeNull();
    // Quick Config swaps the evidence column for itself and back: the run does not start over
    await u.click(screen.getByTestId("qc-open"));
    await u.click(screen.getByTestId("qc-open"));
    expect(total()).toBe(all);
  });

  test("runKeyOf: a run keeps one key (so showing it again is not a new run); no run has none", () => {
    const run = runBody().run;
    expect(runKeyOf(run)).toBe(runKeyOf({ ...run }));
    expect(runKeyOf({ ...run, traceId: "t-2" })).not.toBe(runKeyOf({ ...run, traceId: "t-1" }));
    expect(runKeyOf(null)).toBe("");
  });
});

describe("agent-run: the lab's own CSS never overrides the shared columns (the AR1 check, in this lab)", () => {
  const css = (f) => readFileSync(join(process.cwd(), "src", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const sel = (text) => [...text.matchAll(/([^{}@]+)\{[^{}]*\}/g)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
  test("layout.css and app.css declare none of the selectors agent-run.css owns", () => {
    const owned = new Set(sel(css("agent-run/agent-run.css")));
    const mine = [...sel(css("layout.css")), ...sel(css("app.css"))];
    const clash = [...new Set(mine.filter((s) => owned.has(s) && s !== ".sr-only"))]; // .sr-only is a utility every page declares
    expect(clash).toEqual([]);
  });
  test("Quick Config keeps its own panel rule (it replaces the evidence column in the same row); agent-run.css loads after standalone-ui.css and before app.css", () => {
    expect(css("layout.css")).toMatch(/\.qc \{[^}]*flex: 999 1 360px/);
    const main = readFileSync(join(process.cwd(), "src/main.jsx"), "utf8");
    const at = (s) => main.indexOf(s);
    expect(at("styles/standalone-ui.css")).toBeGreaterThan(-1);
    expect(at("agent-run/agent-run.css")).toBeGreaterThan(at("styles/standalone-ui.css"));
    expect(at("./app.css")).toBeGreaterThan(at("agent-run/agent-run.css"));
  });
  test("the Ping mark is served from the page's own origin (public/branding/ping-logo.png)", () => {
    expect(readFileSync(join(process.cwd(), "public/branding/ping-logo.png")).length).toBeGreaterThan(1000);
  });
});

describe("agent-run: review fixes in the lab", () => {
  test("a Guide-routed use case that the engine computed has no banner and no reply in the saved file (the chat says it is a guide)", async () => {
    ROUTES.UC5 = { route: "Guide", app: null, basis: null };
    let blob = null;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn((b) => { blob = b; return "blob:g"; }), revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      await boot();
      const u = userEvent.setup();
      await u.click(screen.getByTestId("uc-UC5"));
      await u.click(await screen.findByTestId("run"));
      await screen.findByTestId("turn-guide-say");
      await waitFor(() => expect(screen.getByTestId("replay-run").getAttribute("aria-disabled")).toBeNull());
      expect(screen.queryByTestId("verdict-banner")).toBeNull();
      await u.click(screen.getByTestId("save-run"));
      const text = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsText(blob); });
      expect(JSON.parse(text).turns).toEqual([]); // the chat has no reply for a Guide, so the saved file has none either
    } finally { delete ROUTES.UC5; }
  });

  test("Save run writes agent-run/1 with the turn's words, who answered and the OUTCOME; Replay is wired; Copy copies the reply", async () => {
    let blob = null;
    const create = vi.fn((b) => { blob = b; return "blob:x"; });
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {}); // jsdom cannot navigate to a blob: url
    const readBlob = (b) => new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsText(b); });
    await boot();
    const u = userEvent.setup(); // installs its own clipboard
    await pickPrompt(u, "UC5");
    const turn = await screen.findByTestId("turn");
    await within(turn).findByTestId("turn-answer");
    await u.click(within(turn).getByRole("button", { name: "Copy reply" }));
    expect(await navigator.clipboard.readText()).toBe(within(turn).getByTestId("turn-answer-text").textContent);
    await u.click(screen.getByTestId("save-run"));
    expect(create).toHaveBeenCalledTimes(1);
    const file = JSON.parse(await readBlob(blob));
    expect(file.format).toBe("agent-run/1");
    expect(file.turns).toHaveLength(1);
    expect(file.turns[0]).toMatchObject({ you: "use the wrong scope", outcome: expect.any(String) });
    expect(file.turns[0].outcome).toBe(within(turn).getByTestId("turn-outcome").textContent); // the verdict is in the file, not null
    expect(file.turns[0].text).toBeTruthy();
    expect(file.hops.length).toBeGreaterThan(0);
    await u.click(screen.getByTestId("replay-run")); // wired: it does not throw and the run stays on screen
    expect(screen.getByTestId("evidence-count").textContent).toMatch(/^UC5 ·/);
  });

  test("New chat does not leave the previous run's Now line over the empty starter; the starter card names Mock IdP in Mock", async () => {
    await boot();
    expect(screen.getByTestId("starter-actor-idp").textContent).toMatch(/Mock IdP/);
    const u = userEvent.setup();
    await pickPrompt(u, "UC1");
    await screen.findByTestId("turn-answer");
    expect(screen.getByTestId("now-line")).toBeTruthy();
    await u.click(screen.getByTestId("new-chat"));
    expect(screen.getByTestId("starters")).toBeTruthy();
    expect(screen.queryByTestId("now-line")).toBeNull();
  });

  test("the no-view message keeps its Quick Config pointer", async () => {
    await boot();
    const u = userEvent.setup();
    await u.click(screen.getByTestId("qc-open"));
    await u.click(screen.getByTestId("qc-sequence-off"));
    await u.click(screen.getByTestId("qc-tokens-off")); // Sequence and Tokens are the embedded defaults: with both off, no view is embedded
    await u.click(screen.getByTestId("qc-close"));
    expect(screen.getByTestId("no-view").textContent).toMatch(/Pick a tab, or turn one on in Quick Config/);
  });
});
