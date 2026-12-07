import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VERTICALS, STUB_VERTICALS, DEFAULT_CAST, DEFAULT_VERTICAL, OPTIONAL_CAST_KEYS, canonicalVertical, verticalFrom, unfilled, fill, fillDeep, loadCast, verticalList, isFullVertical, isKnownVertical, personaOf, toolFor, roleOf, TOOL_ROLES } from '../src/cast.js';
import { LABELS, EXTRA_TOKENS, NOT_DEMONSTRATED, rawStory } from '../src/data.js';
import { buildStory, renderTalkTrackMarkdown } from '../src/story.js';
import { AIRLINE, RETIRED_AIRLINE_NAMES } from '../src/brand/airlineBrand.js';

test('four full vertical packs define every {{token}} the labels and the story use; a test fails on any undefined token', () => {
  assert.deepEqual(Object.keys(VERTICALS), ['airlines', 'banking', 'healthcare', 'retail']);
  const text = JSON.stringify(rawStory());
  for (const [v, pack] of Object.entries(VERTICALS)) {
    const known = { ...pack, ...Object.fromEntries(EXTRA_TOKENS.map((t) => [t, 'x'])) };
    assert.deepEqual(unfilled(text, known), [], v);
    assert.deepEqual(unfilled(JSON.stringify(buildStory(pack, v)), pack), [], `${v}: the filled story has no token left`);
  }
  assert.deepEqual(unfilled('{{castBrand}} and {{castMissing}} and {{__proto__}} and {{constructor}}', DEFAULT_CAST), ['castMissing', '__proto__', 'constructor']);
});

test('all packs share one set of keys, every value is a plain short string and no host or person is real', () => {
  const keys = Object.keys(VERTICALS.banking).sort();
  for (const [v, pack] of Object.entries(VERTICALS)) {
    assert.deepEqual(Object.keys(pack).filter((k) => !OPTIONAL_CAST_KEYS.includes(k)).sort(), keys, v);
    for (const val of Object.values(pack)) { assert.equal(typeof val, 'string'); assert.ok(val.length > 0 && val.length < 41); assert.ok(!/[:/@]/.test(val)); }
  }
  assert.equal(new Set(Object.values(VERTICALS).map((p) => p.castUser)).size, 4);
  assert.deepEqual(Object.keys(VERTICALS.airlines).filter((k) => OPTIONAL_CAST_KEYS.includes(k)).sort(), [...OPTIONAL_CAST_KEYS].sort(), 'the airlines pack defines the three optional tool names');
  for (const v of ['banking', 'healthcare', 'retail']) assert.deepEqual(Object.keys(VERTICALS[v]).filter((k) => OPTIONAL_CAST_KEYS.includes(k)), [], `${v} keeps the catalog's names`);
});

test('fill never reads inherited properties: {{__proto__}} and {{constructor}} stay as text', () => {
  assert.equal(fill('a {{__proto__}} b {{constructor}} c {{toString}}', DEFAULT_CAST), 'a {{__proto__}} b {{constructor}} c {{toString}}');
  assert.deepEqual(fillDeep({ a: ['{{castBrand}}', { b: '{{castUser}}' }], n: 1, z: null }, DEFAULT_CAST), { a: [AIRLINE.name, { b: 'emma.hartley' }], n: 1, z: null });
});

test('fillDeep is iterative: a structure 50,000 levels deep does not overflow the stack', () => {
  let deep = '{{castBrand}}'; for (let i = 0; i < 50000; i++) deep = { x: deep };
  let out = fillDeep(deep, DEFAULT_CAST); let n = 0; while (typeof out === 'object') { out = out.x; n++; }
  assert.equal(n, 50000); assert.equal(out, AIRLINE.name);
});

test('six verticals are data stubs (a name only); one customer-flavoured source name is left out', () => {
  const list = verticalList();
  assert.equal(list.length, 10);
  assert.deepEqual(list.filter((v) => v.pack === 'full').map((v) => v.id), ['airlines', 'banking', 'healthcare', 'retail']);
  assert.equal(Object.hasOwn(STUB_VERTICALS, 'airlines'), false, 'airlines is a full pack, no longer a stub');
  assert.deepEqual(list.filter((v) => v.pack === 'stub').map((v) => v.id), Object.keys(STUB_VERTICALS));
  for (const stub of Object.values(STUB_VERTICALS)) assert.equal(typeof stub, 'string');
  assert.equal(isFullVertical('government'), false); assert.equal(isKnownVertical('government'), true);
  for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', '', undefined, null, 1, ['banking']]) { assert.equal(isKnownVertical(bad), false, String(bad)); assert.equal(isFullVertical(bad), false); }
});

test('tools follow the role: the manifest tool is a banking name and a run swaps in the vertical\'s tool for the same role', () => {
  assert.deepEqual(Object.values(TOOL_ROLES).sort(), ['a2a', 'read', 'sensitive', 'write']);
  assert.equal(toolFor(VERTICALS.healthcare, 'create_transfer'), 'pay_bill'); assert.equal(toolFor(VERTICALS.retail, 'get_account_balance'), 'list_orders');
  assert.equal(toolFor(VERTICALS.banking, 'get_account_balance'), 'get_account_balance');
  assert.equal(toolFor(VERTICALS.airlines, 'get_account_balance'), 'get_itinerary'); assert.equal(toolFor(VERTICALS.airlines, 'create_transfer'), 'issue_refund');
  assert.equal(toolFor(VERTICALS.airlines, 'get_sensitive_account_details'), 'get_member_profile'); assert.equal(toolFor(VERTICALS.airlines, 'get_portfolio_summary'), 'request_rebooking');
  assert.equal(toolFor(VERTICALS.airlines, 'show_mortgage'), 'get_flight_status'); assert.equal(toolFor(VERTICALS.airlines, 'get_branch_hours'), 'list_airports'); assert.equal(toolFor(VERTICALS.airlines, 'request_fee_waiver'), 'request_change_fee_waiver');
  assert.equal(toolFor(VERTICALS.banking, 'show_mortgage'), 'show_mortgage', 'the three older packs keep the catalog\'s name for the optional tools');
  assert.equal(toolFor(VERTICALS.retail, 'get_weather'), 'get_weather'); assert.equal(toolFor(VERTICALS.retail, null), null);
  assert.equal(roleOf('__proto__'), null); assert.equal(roleOf('constructor'), null); assert.equal(roleOf('create_transfer'), 'write'); assert.equal(roleOf(undefined), null);
});

test('personas: standard is the pack\'s first customer, premium the second and in the group', () => {
  const p = personaOf(DEFAULT_CAST, 'premium'); const s = personaOf(DEFAULT_CAST, 'standard');
  assert.deepEqual([s.sub, s.groups], [DEFAULT_CAST.castUser, []]); assert.deepEqual([p.sub, p.groups], [DEFAULT_CAST.castUser2, [DEFAULT_CAST.castGroup]]);
  assert.equal(personaOf(DEFAULT_CAST, 'admin').key, 'standard');
});

test('customer.config.json can set only the brand and a one-label host; a bad value is ignored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-cast-'));
  const f = path.join(dir, 'c.json');
  try {
    fs.writeFileSync(f, JSON.stringify({ cast: { brand: 'Acme Test', host: 'acme', castUser: 'evil', custodian: 'x' } }));
    const c = loadCast(f, 'retail');
    assert.equal(c.castBrand, 'Acme Test'); assert.equal(c.castHost, 'acme'); assert.equal(c.castUser, VERTICALS.retail.castUser);
    for (const bad of [{ brand: 'https://x.example', host: 'a.b' }, { brand: 'a@b.example', host: 'Has Space' }, { brand: 'see 10.0.0.1', host: 7 }]) {
      fs.writeFileSync(f, JSON.stringify({ cast: bad }));
      const d = loadCast(f, 'retail'); assert.equal(d.castBrand, VERTICALS.retail.castBrand); assert.equal(d.castHost, VERTICALS.retail.castHost);
    }
    fs.writeFileSync(f, JSON.stringify({ cast: { brand: RETIRED_AIRLINE_NAMES[0] } }));
    assert.equal(loadCast(f).castBrand, RETIRED_AIRLINE_NAMES[0], "a colleague's saved brand override still wins");
    fs.writeFileSync(f, 'not json'); assert.equal(loadCast(f).castBrand, AIRLINE.name);
    assert.equal(loadCast('/nonexistent/c.json', 'healthcare').castBrand, 'Contoso Health');
    assert.equal(loadCast(f, '__proto__').castBrand, AIRLINE.name, 'an unknown vertical falls back to the default');
    assert.equal(loadCast('/nonexistent/c.json', 'banking').castBrand, 'Fabrikam Bank', 'a saved config that says banking keeps working');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('labels cover every hop kind the engine emits, and the talk track on disk is exactly what the data renders', async () => {
  const { MANIFEST } = await import('../src/manifest.js');
  const { runUseCase } = await import('../src/flow.js');
  const kinds = new Set();
  for (const uc of MANIFEST.usecases) for (const h of runUseCase(uc, { cast: DEFAULT_CAST, vertical: DEFAULT_VERTICAL, seed: 'x' }).hops) kinds.add(h.kind);
  for (const k of kinds) assert.ok(Object.hasOwn(LABELS, k), `a label for ${k}`);
  assert.equal(fs.readFileSync(new URL('../../docs/talk-track.md', import.meta.url), 'utf8'), renderTalkTrackMarkdown(DEFAULT_CAST));
});

test('review fix: the presenter text counts the stub verticals correctly (the NOT_DEMONSTRATED line says as many as there are stubs)', () => {
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const line = NOT_DEMONSTRATED.find((l) => /verticals are data stubs/.test(l));
  assert.ok(line.toLowerCase().startsWith(`${words[Object.keys(STUB_VERTICALS).length]} verticals are data stubs`), line);
  assert.equal(Object.keys(STUB_VERTICALS).length, 6);
});

test('airlines is the default: a fresh load, no config and an unknown id all give the shared brand; the old id airline is an alias', () => {
  assert.equal(DEFAULT_VERTICAL, 'airlines'); assert.equal(DEFAULT_CAST.castBrand, AIRLINE.name); assert.equal(DEFAULT_CAST.castHost, AIRLINE.host);
  assert.equal(loadCast(null).castBrand, AIRLINE.name);
  assert.equal(verticalFrom('airline'), 'airlines'); assert.equal(canonicalVertical('airline'), 'airlines'); assert.equal(isFullVertical('airline'), true);
  assert.equal(loadCast(null, 'airline').castBrand, AIRLINE.name);
  for (const bad of ['government', '__proto__', 'nope', undefined]) assert.equal(verticalFrom(bad), 'airlines', String(bad));
  assert.equal(canonicalVertical('__proto__'), '__proto__'); assert.equal(canonicalVertical(7), 7);
  for (const [v, brand] of [['banking', 'Fabrikam Bank'], ['healthcare', 'Contoso Health'], ['retail', 'Northwind Retail']]) assert.equal(loadCast(null, v).castBrand, brand, v);
});

test('the airlines pack follows the fleet vocabulary: shared brand and host, emma.hartley, and a booking-flavoured tool set', () => {
  assert.deepEqual(VERTICALS.airlines, {
    castBrand: AIRLINE.name, castHost: AIRLINE.host, castUser: 'emma.hartley', castUser2: 'noah.reyes', castOwner2: 'grace.okafor', castAgent: 'passenger-chat-agent', castAgent2: 'rebooking-specialist', castAgent3: 'rogue-travel-bot',
    castAdmin: 'priya.nair', castMoney: `${AIRLINE.loyaltyProgram} account`, castReadTool: 'get_itinerary', castWriteTool: 'issue_refund', castSensitiveTool: 'get_member_profile', castA2aTool: 'request_rebooking',
    castAsset: 'booking', castAction: 'refund', castGroup: 'gold-tier',
    castPublicTool: 'list_airports', castStatusTool: 'get_flight_status', castRequestTool: 'request_change_fee_waiver',
  });
});
