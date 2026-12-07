// The shared airline brand is the default story (owner, 2026-11-28): the airlines pack runs every use case to the catalog's outcome, shows no other brand, person,
// tool or finance wording anywhere a visitor can read it, and the three older packs and the old `airline` id keep working.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MANIFEST } from '../src/manifest.js';
import { DEFAULT_VERTICAL, VERTICALS, loadCast, toolFor } from '../src/cast.js';
import { runUseCase } from '../src/flow.js';
import { buildStory, renderTalkTrackMarkdown } from '../src/story.js';
import { PROMPTS, promptsFor, localize } from '../src/routes.js';
import { REPLIES } from '../src/replies.js';
import { PERSONAS } from '../src/cast.js';
import { withServer, get, run } from './helpers.js';
import { AIRLINE, findRetiredNames, flightNumber } from '../src/brand/airlineBrand.js';

// The retired names guard: the earlier airline brands, the other packs' brands, people and tools, and the banking words of the catalog's chips and stories.
// Protocol names and scopes (accounts:read, transfers:write ...) stay: a story must never name a scope the real token does not carry, so they are not on the list.
const RETIRED = [
  /Meridian/i, /Larkspur/i, /Skyline Air/i, /Northwind/i, /Contoso/i, /Fabrikam/i, /Tessera/i, /Harbor/i, /Vellum/i,
  /alex\.morgan/, /sam\.rivera/, /dana\.whitfield/, /concierge-agent/, /portfolio-specialist/, /research-generalist/,
  /get_account_balance/, /create_transfer/, /get_sensitive_account_details/, /get_portfolio_summary/, /show_mortgage/, /get_branch_hours/, /request_fee_waiver/,
  /mortgage/i, /checking (account|balance|and)|from checking/i, /savings/i, /\bbank\b|banking/i, /fabrikam/i, /balance/i, /\btransfer/i,
];
// The real token's scopes and the lab's intent claim are protocol names, not story words: removed before the scan.
const PROTOCOL = /transfers:write|accounts:read|accounts:sensitive|portfolio:read|transfer:limited/g;
const leaks = (text) => [...RETIRED.filter((re) => re.test(text.replace(PROTOCOL, ''))).map(String), ...findRetiredNames(text)];
// Mock tokens are base64url JWTs: their text is claims and signatures, checked through the decoded run fields instead.
const readable = (value) => JSON.stringify(value).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, 'JWT');

test('airlines is the default vertical on the server and the shared brand is the brand of a fresh run', () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines');
  const r = runUseCase(MANIFEST.usecases.find((u) => u.id === 'UC1'), { cast: loadCast(null), vertical: DEFAULT_VERTICAL, seed: 'x' });
  assert.equal(r.vertical, 'airlines');
  assert.ok(readable(r).includes(AIRLINE.emailDomain));
  assert.ok(r.hops.find((h) => h.kind === 'agent-reply').response.body.reply.startsWith(`You have 2 upcoming trips: ${flightNumber(214)} to Denver`));
});

test('retired names: nothing in the airlines story, talk track, use case list, prompts or any of the 87 runs (both personas) names another brand, person, tool or finance word', async () => {
  const cast = VERTICALS.airlines;
  // The story carries the vertical picker's list (every pack's brand, by design); everything else in it is the airline's own.
  const { verticals, fullVerticals, ...story } = buildStory(cast, 'airlines');
  assert.ok(verticals.some((v) => v.id === 'banking') && fullVerticals.includes('airlines'));
  assert.deepEqual(leaks(readable(story)), [], 'the story');
  assert.deepEqual(leaks(renderTalkTrackMarkdown(cast)), [], 'the talk track');
  assert.deepEqual(leaks(readable(promptsFor('airlines'))), [], 'the prompts');
  assert.deepEqual(leaks(readable(REPLIES.values.airlines) + readable(REPLIES.replies.airlines) + readable(REPLIES.proposals.airlines)), [], 'the replies');
  for (const file of ['docs/talk-track.md', 'content-pack.json', 'data/usecases.json']) {
    assert.deepEqual(findRetiredNames(fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')), [], file);
  }
  const bad = [];
  for (const persona of [undefined, ...PERSONAS]) for (const uc of MANIFEST.usecases) {
    const r = runUseCase(uc, { cast, vertical: 'airlines', persona, seed: 'sweep' });
    const l = leaks(readable(r));
    if (l.length) bad.push(`${persona} ${uc.id}: ${l.join(' ')}`);
    // the situation's own persona decides the outcome (UC21 needs the premium member), so the catalog outcome is checked on that default run
    if (persona === undefined) assert.equal(r.matchesExpected, r.computed ? true : null, `${uc.id} reaches the catalog outcome`);
  }
  assert.deepEqual(bad, [], 'every run');
  await withServer(async (url) => {
    const list = await (await get(url, '/api/usecases')).json();
    assert.equal(list.vertical, 'airlines');
    const l = leaks(readable(list.tracks.flatMap((t) => t.usecases.map(({ id, title, buyerStory, pingOneSolution, trigger, tool }) => ({ id, title, buyerStory, pingOneSolution, trigger, tool })))));
    assert.deepEqual(l, [], 'the use case list');
    const ran = await run(url, 'UC7', {});
    assert.equal(ran.body.run.vertical, 'airlines'); assert.equal(ran.body.run.useCase.id, 'UC7');
    assert.deepEqual(leaks(readable(ran.body)), [], 'a default run over HTTP');
    const shown = await (await get(url, '/api/story?vertical=airlines')).json();
    assert.equal(shown.cast.castBrand, AIRLINE.name);
  });
});

test('the old banking text is the catalog\'s own: banking, healthcare and retail are byte-identical to the catalog (localize returns the same object)', () => {
  for (const v of ['banking', 'healthcare', 'retail']) for (const uc of MANIFEST.usecases) assert.equal(localize(uc, v), uc, `${v}/${uc.id}`);
  assert.equal(localize(MANIFEST.usecases.find((u) => u.id === 'UC33'), 'airlines').title, 'Flight status');
  assert.equal(MANIFEST.usecases.find((u) => u.id === 'UC33').title, 'My mortgage', 'the catalog row itself is never edited');
});

test('airlines chips: the read chip and the two refund chips show the pack\'s own words, and no chip in the pack is a banking prompt', () => {
  const chips = Object.fromEntries(MANIFEST.usecases.filter((u) => u.trigger?.type === 'chip').map((u) => [u.id, localize(u, 'airlines').trigger.text]));
  assert.equal(chips.UC1, 'show my itinerary'); assert.equal(chips.UC3, 'show my itinerary'); assert.equal(chips.UC22, 'refund $150 for my cancelled flight'); assert.equal(chips.UC27, 'refund $600 for my cancelled flight');
  assert.equal(chips.UC7, 'refund $600 for my cancelled flight');
  assert.deepEqual(leaks(JSON.stringify(chips)), []);
});

test('the airlines tool set: every tool a run calls is an airline tool or a vertical-neutral one, resolved through toolFor', () => {
  const cast = VERTICALS.airlines;
  const tools = new Set(MANIFEST.usecases.filter((u) => u.primaryTool).map((u) => toolFor(cast, u.primaryTool)));
  for (const want of ['get_itinerary', 'issue_refund', 'get_member_profile', 'request_rebooking', 'get_flight_status', 'list_airports', 'request_change_fee_waiver']) assert.ok(tools.has(want), want);
  for (const gone of ['get_account_balance', 'create_transfer', 'get_sensitive_account_details', 'get_portfolio_summary', 'show_mortgage', 'get_branch_hours', 'request_fee_waiver']) assert.ok(!tools.has(gone), gone);
});

test('the old id airline selects the airlines pack over HTTP; an unknown id is refused as before; a saved banking choice still runs banking', async () => {
  await withServer(async (url) => {
    const a = await run(url, 'UC1', { vertical: 'airline' });
    assert.equal(a.status, 200); assert.equal(a.body.run.vertical, 'airlines');
    assert.match(a.body.run.hops.find((h) => h.kind === 'agent-reply').response.body.reply, /itinerary|trips/);
    const b = await run(url, 'UC1', { vertical: 'banking' });
    assert.equal(b.body.run.vertical, 'banking');
    assert.match(b.body.run.hops.find((h) => h.kind === 'agent-reply').response.body.reply, /Your checking balance is \$4,250\.00/);
    assert.equal((await run(url, 'UC1', { vertical: 'nonesuch' })).status, 400);
    const p = await (await get(url, '/api/prompts?vertical=airline')).json();
    assert.equal(p.vertical, 'airlines'); assert.equal(p.prompts.length, PROMPTS.verticals.airlines.length);
  });
});

test('another pack\'s run never carries the airline brand', () => {
  for (const v of ['banking', 'healthcare', 'retail']) {
    const r = runUseCase(MANIFEST.usecases.find((u) => u.id === 'UC1'), { cast: VERTICALS[v], vertical: v, seed: 'x' });
    assert.deepEqual(findRetiredNames(readable(r)), [], v);
  }
});
