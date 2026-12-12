// test-search.mjs — the solver held to a brute force, then run on the real data.
//   node scripts/test-search.mjs [cases] [part: 1 or 2]
//
// PART 1  Random small tables. A brute force that shares nothing with
//   search.js lists every set of five pieces for which SOME decoration
//   placement meets the query. The solver must list exactly the same sets:
//   one too many is a wrong set, one too few is a missed set.
// PART 2  Real data. A fixed list of requests; every result is re-checked by
//   the checker, and nothing may be dropped by the guard.
import { DATA, SSEngine, SSSearch, SSGuard, makeSkills, ok, done } from "./load.mjs";

const SLOTS = SSEngine.SLOTS;
// ---- a small seeded generator -------------------------------------------
function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return { next, int, pick: list => list[int(0, list.length - 1)], chance: p => next() < p };
}
import { region, all, encode, withTop } from "./ranks.mjs";
// made-when strings, as build-data.mjs writes them
const MASKS = [region(1, 1), region(1, 1), region(3, 2), region(4, 0), region(7, 6), region(0, 7), region(9, 0), region(0, 9), region(0, 11),
  all(region(2, 5), region(8, 3)), region(0, 0)].map(r => encode(withTop(r)));
const TREES = [2, 3, 4, 5, 6, 7];
// Small steps (3 / 5 / 7 where the game has 10 / 15 / 20) keep the brute
// force small; the checker and the solver both read the steps from the table.
const STEPS = [-7, -5, -3, 3, 5, 7];
// U draws which pieces have no smithy recipe (u: 1) and whether the query
// leaves them out. It is a second generator, so the tables and queries are
// the ones R alone would make.
function makeTables(R, maxActive, U) {
  const rows = [], names = {};
  let id = 0;
  for (const t of TREES) {
    const p1 = ++id, p2 = R.chance(0.6) ? ++id : p1, p3 = R.chance(0.3) ? ++id : p2;
    const n1 = R.chance(0.7) ? ++id : 0, n2 = n1 && R.chance(0.4) ? ++id : n1, n3 = n2;
    rows.push([t, n3, n2, n1, R.chance(0.15) ? 0 : p1, p2, p3]);
  }
  for (let i = 1; i <= id; i++) names[i] = "S" + i;
  const skills = makeSkills(rows, names, STEPS, maxActive || 6);
  const armor = {};
  for (const slot of SLOTS) {
    armor[slot] = {};
    const n = R.int(2, 4);
    for (let id = 1; id <= n; id++) {
      const torso = slot !== "chest" && R.chance(0.15);
      const sk = [];
      if (!torso) for (const t of TREES) if (R.chance(0.4)) sk.push([t, R.pick([-3, -2, -1, 1, 1, 2, 2, 3, 4])]);
      armor[slot][id] = {
        n: `${slot}${id}`, r: 1, c: R.pick([0, 0, 0, 1, 2]), g: R.pick([0, 0, 0, 1, 2]),
        s: torso ? 0 : R.int(0, 3), sk, res: [0, 0, 0, 0, 0], d: [R.int(1, 9), R.int(10, 40)],
        k: 0, a: R.pick(MASKS), ...(torso ? { t: 1 } : {}),
      };
      if (U && U.chance(0.3)) armor[slot][id].u = 1;
    }
  }
  const decos = {};
  const nd = R.int(3, 6);
  for (let i = 0; i < nd; i++) {
    const s = R.int(1, 3);
    const up = R.pick(TREES);
    const sk = [[up, R.int(1, 2) + (s - 1) * R.int(1, 2)]];
    if (R.chance(0.6)) { let down; do down = R.pick(TREES); while (down === up); sk.push([down, -R.int(1, 2)]); }
    decos[100 + i] = { n: "J" + i, s, sk, a: R.pick(MASKS) };
  }
  return { skills, armor, decos };
}
function makeQuery(R, T, U) {
  const want = [];
  const trees = TREES.slice().sort(() => R.next() - 0.5).slice(0, R.int(1, 3));
  for (const t of trees) { const ups = T.skills.active[t].filter(l => l[0] > 0); if (ups.length) want.push([t, R.pick(ups)[0]]); }
  if (!want.length) want.push([TREES[0], (T.skills.active[TREES[0]].find(l => l[0] > 0) || [STEPS[4]])[0]]);
  const q = { want, cls: R.int(1, 2), gender: R.int(1, 2), weaponSlots: R.int(0, 3), village: R.pick([0, 1, 3, 4, 7, 8, 9, 9]), guild: R.pick([0, 1, 2, 5, 6, 7, 9, 11, 11]),
    noNegative: R.chance(0.5), pins: {}, exclude: [], owned: null };
  if (R.chance(0.2)) { const s = R.pick(SLOTS); q.pins[s] = Number(R.pick(Object.keys(T.armor[s]))); }
  if (R.chance(0.3)) { const s = R.pick(SLOTS); q.exclude.push(`${s}-${R.pick(Object.keys(T.armor[s]))}`); }
  if (R.chance(0.3)) {
    q.owned = { armor: {}, decos: {} };
    for (const s of SLOTS) q.owned.armor[s] = Object.keys(T.armor[s]).map(Number).filter(() => R.chance(0.75));
    for (const id of Object.keys(T.decos)) q.owned.decos[id] = R.pick([0, 1, 1, 2, 3, 9]);
  }
  if (U) { const pick = U.pick([undefined, true, false, false]); if (pick !== undefined) q.uncraftable = pick; }
  return q;
}

// ---- the brute force ------------------------------------------------------
// Every way to fill one container of `cap` slots (multisets of jewels).
function fills(T, cap) {
  const ids = Object.keys(T.decos).map(Number);
  const out = [];
  (function rec(start, left, cur) {
    out.push(cur.slice());
    for (let i = start; i < ids.length; i++) if (T.decos[ids[i]].s <= left) { cur.push(ids[i]); rec(i, left - T.decos[ids[i]].s, cur); cur.pop(); }
  })(0, cap, []);
  return out;
}
// Does some placement make the set pass the checker? Tries every placement,
// container by container, keeping one placement per distinct (totals, jewels
// used) — those are all the checker reads. Each survivor is then verified as
// a real build.
function bruteOne(T, q, ids) {
  const conts = [...SLOTS.filter(s => ids[s] != null).map(s => [s, T.armor[s][ids[s]].s]), ["weapon", q.weaponSlots]];
  const build = { weapon: { slots: q.weaponSlots, decos: [] }, pieces: {} };
  for (const s of SLOTS) build.pieces[s] = ids[s] != null ? { id: ids[s], decos: [] } : null;
  // What one container's fill adds, read off the checker itself (totals are
  // linear in the decorations, so each fill is totalled once, on its own).
  const base = SSEngine.compute(build, T).treePoints;
  const vecOf = tp => TREES.map(t => tp[t] || 0);
  const baseVec = vecOf(base);
  let states = new Map([["", { vec: baseVec, uses: {}, placement: [] }]]);
  for (const [name, cap] of conts) {
    const target = name === "weapon" ? build.weapon : build.pieces[name];
    const options = fills(T, cap).map(f => {
      target.decos = f;
      const v = vecOf(SSEngine.compute(build, T).treePoints);
      target.decos = [];
      return { f, delta: v.map((x, i) => x - baseVec[i]) };
    });
    const next = new Map();
    for (const [, st] of states) for (const o of options) {
      const vec = st.vec.map((x, i) => x + o.delta[i]);
      const uses = Object.assign({}, st.uses);
      for (const id of o.f) uses[id] = (uses[id] || 0) + 1;
      const sig = JSON.stringify([vec, Object.keys(uses).sort().map(k => [k, uses[k]])]);
      if (!next.has(sig)) next.set(sig, { vec, uses, placement: st.placement.concat([[name, o.f]]) });
    }
    states = next;
  }
  for (const [, st] of states) {
    for (const [n, list] of st.placement) (n === "weapon" ? build.weapon : build.pieces[n]).decos = list;
    if (SSEngine.verify(build, q, T).ok) return true;
  }
  return false;
}
function brute(T, q) {
  const opts = SLOTS.map(s => SSSearch.candidates(T, q, s).length ? Object.keys(T.armor[s]).map(Number) : [null]);
  const found = new Set();
  (function rec(i, ids) {
    if (i === SLOTS.length) { if (craftable(T, q, ids) && bruteOne(T, q, ids)) found.add(SLOTS.map(s => ids[s]).join("/")); return; }
    for (const id of opts[i]) { ids[SLOTS[i]] = id; rec(i + 1, ids); }
  })(0, {});
  return found;
}
const keyOf = b => SLOTS.map(s => (b.pieces[s] ? b.pieces[s].id : null)).join("/");
// With the Uncraftable armor option off, the only piece with no smithy recipe
// a set may hold is a pinned one. Read off the tables, not through the checker.
const craftable = (T, q, ids) => q.uncraftable !== false ||
  SLOTS.every(s => ids[s] == null || !T.armor[s][ids[s]].u || (q.pins && q.pins[s] === ids[s]));
const idsOf = b => Object.fromEntries(SLOTS.map(s => [s, b.pieces[s] ? b.pieces[s].id : null]));

// ---- part 1 -----------------------------------------------------------
const ONLY = process.argv[3];
const CASES = ONLY === "2" ? 0 : Number(process.argv[2] || 400);
let nonEmpty = 0, totalSets = 0;
for (let seed = 1; seed <= CASES; seed++) {
  const R = rng(seed), U = rng(7000000 + seed);
  const T = makeTables(R, 0, U);
  const q = makeQuery(R, T, U);
  const want = brute(T, q);
  const got = new Set();
  let allOk = true;
  for (const b of SSSearch.all(T, q)) {
    got.add(keyOf(b)); if (!SSEngine.verify(b, q, T).ok) allOk = false;
    ok(craftable(T, q, idsOf(b)), `seed ${seed}: all() returned an unpinned piece with no recipe, the option off`);
  }
  const missed = [...want].filter(k => !got.has(k)), extra = [...got].filter(k => !want.has(k));
  ok(allOk, `seed ${seed}: a set from all() fails the checker`);
  ok(!missed.length, `seed ${seed}: missed ${missed.length} set(s), e.g. ${missed[0]}`);
  ok(!extra.length, `seed ${seed}: ${extra.length} wrong set(s), e.g. ${extra[0]}`);
  // search(): the grouped results the app shows. Each passes the guard, and
  // together their interchangeable pieces cover every brute-force set.
  const stats = {};
  const covered = new Set();
  for (const r of SSGuard.checked(SSSearch.search(T, q, { limit: 1e9, memberBudget: 1e9 }, stats), q, T, stats)) {
    if (!r) continue;
    ok(want.has(keyOf(r.build)), `seed ${seed}: search() showed a set the brute force rejects`);
    (function rec(i, cur) {
      if (i === SLOTS.length) { covered.add(cur.join("/")); return; }
      for (const id of r.alts[SLOTS[i]]) rec(i + 1, cur.concat([id]));
    })(0, []);
  }
  ok(stats.dropped === 0, `seed ${seed}: the guard dropped ${stats.dropped}`);
  ok([...want].every(k => covered.has(k)), `seed ${seed}: search() results do not cover every set`);
  if (!q.noNegative) ok(covered.size === want.size, `seed ${seed}: alternatives include a set that is not valid`);
  if (want.size) nonEmpty++;
  totalSets += want.size;
}
console.log(`part 1: ${CASES} random cases, ${nonEmpty} with at least one set, ${totalSets} sets compared`);

// ---- part 1b: the six-skill limit, made tight ------------------------------
// With the limit cut to 3 it binds often. A set that has the points but
// loses a wanted skill to the limit is still a result (flagged), so the
// solver must return exactly the brute force's sets here too. The solver may
// flag a set that some other placement would clear; that count is printed.
{
  let sets = 0, missed = 0, missedNeg = 0, flagged = 0, cases = Math.floor(CASES / 4);
  for (let seed = 1; seed <= cases; seed++) {
    const R = rng(100000 + seed), U = rng(7100000 + seed);
    const T = makeTables(R, 3, U);
    const q = makeQuery(R, T, U);
    const want = brute(T, q);
    const got = new Set();
    for (const b of SSSearch.all(T, q)) { got.add(keyOf(b)); const v = SSEngine.verify(b, q, T); if (v.limited.length) flagged++; ok(v.ok, `limit seed ${seed}: a set from all() fails the checker`); }
    ok([...got].every(k => want.has(k)), `limit seed ${seed}: a wrong set under the tight limit`);
    sets += want.size; { const m = [...want].filter(k => !got.has(k)).length; if (q.noNegative) missedNeg += m; else missed += m; }
    if (process.env.SS_SHOW) for (const k of want) if (!got.has(k)) {
      const ids = {}; k.split("/").forEach((v, i) => { ids[SLOTS[i]] = v === "null" || v === "" ? null : Number(v); });
      console.log("MISSED seed", seed, JSON.stringify(q), k);
      for (const s of SLOTS) if (ids[s] != null) console.log(" ", s, JSON.stringify(T.armor[s][ids[s]]));
      console.log("  decos", JSON.stringify(T.decos)); console.log("  steps", JSON.stringify(T.skills.steps));
    }
  }
  // Allowed to be missed, with negative skills hidden only: a set whose
  // negative skill is kept from activating solely by the limit being full
  // before it (see judge() in search.js).
  ok(missed === 0, `part 1b: ${missed} sets not found under the tight limit`);
  console.log(`part 1b: ${cases} cases with the limit at 3: ${sets} sets, ${missed} not found, ${missedNeg} not found with negative skills hidden (allowed), ${flagged} returned flagged`);
}

// ---- the Uncraftable armor option, on a fixed small table -------------------
// Two heads give the wanted skill; head 2 has no smithy recipe.
{
  const A = encode(withTop(region(1, 1)));
  const piece = (n, sk, u) => ({ n, r: 1, c: 0, g: 0, s: 0, sk, res: [0, 0, 0, 0, 0], d: [1, 2], k: 0, a: A, ...(u ? { u: 1 } : {}) });
  const T = { skills: makeSkills([[2, 0, 0, 0, 1, 1, 1]], { 1: "S1" }, STEPS), decos: {},
    armor: { head: { 1: piece("h1", [[2, 3]]), 2: piece("h2", [[2, 3]], 1), 3: piece("h3", [[2, 4]], 1) }, chest: { 1: piece("c1", []) }, arms: { 1: piece("a1", []) }, waist: { 1: piece("w1", []) }, legs: { 1: piece("l1", [], 1), 2: piece("l2", []) } } };
  const Q = o => Object.assign({ want: [[2, 3]], cls: 1, gender: 1, weaponSlots: 0, village: 9, guild: 11, noNegative: false, pins: {}, exclude: [], owned: null }, o);
  const sets = q => [...SSSearch.all(T, q)].map(b => `${b.pieces.head.id}/${b.pieces.legs.id}`).sort().join(" ");
  const every = "1/1 1/2 2/1 2/2 3/1 3/2";
  ok(sets(Q({})) === every && sets(Q({ uncraftable: true })) === every, `option on or missing: every set (${sets(Q({}))})`);
  ok(sets(Q({ uncraftable: false })) === "1/2", `option off: only the craftable set (${sets(Q({ uncraftable: false }))})`);
  ok(sets(Q({ uncraftable: false, pins: { head: 2 } })) === "2/2", "option off: a pinned piece with no recipe is used, the other parts stay craftable");
  ok(sets(Q({ uncraftable: false, pins: { head: 2, legs: 1 } })) === "2/1", "option off: two pins");
  ok(SSSearch.candidates(T, Q({ uncraftable: false }), "head").join() === "1" && SSSearch.candidates(T, Q({}), "head").join() === "1,2,3", "candidates() honours the option");
  for (const q of [Q({ uncraftable: false }), Q({ uncraftable: false, pins: { head: 3 } })]) {
    const stats = {}, shown = new Set();
    for (const r of SSGuard.checked(SSSearch.search(T, q, { limit: 1e9, memberBudget: 1e9 }, stats), q, T, stats)) if (r)
      for (const s of SLOTS) for (const id of r.alts[s]) { shown.add(`${s}${id}`); ok(!T.armor[s][id].u || q.pins[s] === id, `search() offered ${s} ${id}, which has no recipe`); }
    ok(stats.dropped === 0 && shown.has("legs2") && shown.has(q.pins.head ? "head3" : "head1"), "search() with the option off: the guard dropped nothing");
  }
  const bad = { weapon: { slots: 0, decos: [] }, pieces: { head: { id: 2, decos: [] }, chest: { id: 1, decos: [] }, arms: { id: 1, decos: [] }, waist: { id: 1, decos: [] }, legs: { id: 2, decos: [] } } };
  ok(!SSEngine.verify(bad, Q({ uncraftable: false }), T).ok && SSEngine.verify(bad, Q({}), T).ok, "the checker fails a set with an unpinned piece with no recipe, the option off");
}

// ---- part 2 -----------------------------------------------------------
const tree = name => Number(Object.keys(DATA.skills.trees).find(t => DATA.skills.trees[t] === name));
const skill = name => {
  for (const t of Object.keys(DATA.skills.active)) for (const [pts, n] of DATA.skills.active[t]) if (n === name) return [Number(t), pts];
  throw new Error("no skill " + name);
};
const REQUESTS = [
  { names: ["Attack Up (Large)"], cls: 1 },
  { names: ["Attack Up (Large)", "Sharpness +1"], cls: 1, weaponSlots: 1 },
  { names: ["Attack Up (Large)", "Sharpness +1", "Reckless Abandon+3"], cls: 1, weaponSlots: 3, noNegative: true },
  { names: ["Earplug", "Evade +2"], cls: 2, gender: 2, weaponSlots: 2 },
  { names: ["High Grade Earplug", "Sharpness +1", "Attack Up (Small)"], cls: 1, weaponSlots: 2 },
  { names: ["Guard +2", "Guard Inc", "Attack Up (Medium)"], cls: 1, weaponSlots: 1, noNegative: true },
  { names: ["Attack Up (Small)"], cls: 1, village: 0, guild: 3 },
  { names: ["Attack Up (Small)"], cls: 1, village: 4, guild: 0 },
  { names: ["Health +50", "Attack Up (Large)", "Defense +40", "Evade +2", "Sharpness +1"], cls: 1, weaponSlots: 3 },
  { names: ["Attack Up (Small)"], cls: 1, uncraftable: false },
];
for (const req of ONLY === "1" ? [] : REQUESTS) {
  let want;
  try { want = req.names.map(skill); } catch (e) { ok(false, `${e.message} (the request list uses the ladders' own names)`); continue; }
  const q = { want, cls: req.cls, gender: req.gender || 1, weaponSlots: req.weaponSlots || 0, village: req.village == null ? 9 : req.village, guild: req.guild == null ? 11 : req.guild,
    noNegative: !!req.noNegative, pins: {}, exclude: [], owned: null };
  if (req.uncraftable !== undefined) q.uncraftable = req.uncraftable;
  const stats = {};
  const t0 = Date.now();
  let n = 0;
  for (const r of SSGuard.checked(SSSearch.search(DATA, q, { limit: 300 }, stats), q, DATA, stats)) {
    if (!r) continue;
    n++;
    if (q.uncraftable === false)
      ok(SLOTS.every(s => r.alts[s].every(id => id == null || !DATA.armor[s][id].u)), `${req.names}: a shown piece has no recipe and the option is off`);
    for (const [t, thr] of want) ok(r.check.treePoints[t] >= thr, `${req.names}: a shown set is short on ${DATA.skills.trees[t]}`);
  }
  ok(stats.dropped === 0, `${req.names}: the guard dropped ${stats.dropped}`);
  console.log(`  ${req.names.join(" + ")}: ${n} shown${stats.capped ? " (capped)" : ""}, ${stats.combos} combinations, ${stats.rejected} rejected, ${stats.unresolved} unresolved, ${stats.nodes} nodes, ${Date.now() - t0} ms`);
}

// Extra skills: for a request, every other tree that some set can add to the
// wanted skills must show up as an extra skill in the list.
for (const names of ONLY === "1" ? [] : [["Sharpness +1", "Earplug", "Attack Up (Small)"], ["Evade +1", "Guard +1"]]) {
  const want = names.map(skill), wanted = new Set(want.map(w => w[0]));
  const base = { want, cls: 1, gender: 1, weaponSlots: 1, village: 9, guild: 11, noNegative: false, pins: {}, exclude: [], owned: null };
  const got = new Set(), stats = {};
  const q = Object.assign({}, base, { extras: true });
  for (const r of SSGuard.checked(SSSearch.search(DATA, q, { limit: 300 }, stats), q, DATA, stats))
    if (r) for (const a of r.check.active) if (a.points > 0 && !wanted.has(a.tree)) got.add(a.tree);
  ok(stats.dropped === 0, `${names} with extras: the guard dropped ${stats.dropped}`);
  let can = 0;
  for (const t of Object.keys(DATA.skills.steps).map(Number)) {
    if (t === DATA.skills.TORSO || wanted.has(t)) continue;
    const k = [3, 4, 5].find(i => DATA.skills.steps[t][i]);
    if (k == null) continue;
    const q4 = Object.assign({}, base, { want: want.concat([[t, DATA.skills.STEP_AT[k]]]) });
    let found = false;
    for (const r of SSGuard.checked(SSSearch.search(DATA, q4, { limit: 300 }, {}), q4, DATA, {})) if (r && !r.limited.length) { found = true; break; }
    if (!found) continue;
    can++;
    ok(got.has(t), `${names} with extras: no set shown adds ${DATA.skills.trees[t]}, though one exists`);
  }
  console.log(`  ${names.join(" + ")} with extras: ${got.size} extra trees shown, ${can} possible`);
}
done("test-search");
