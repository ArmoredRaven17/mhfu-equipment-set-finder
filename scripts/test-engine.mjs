// test-engine.mjs — the checker on made-up tables and on the real data.
//   node scripts/test-engine.mjs
import { DATA, SSEngine, makeSkills, ok, done } from "./load.mjs";

import { region, encode, withTop } from "./ranks.mjs";
const A = (vm, gm) => encode(withTop(region(vm, gm))); // made from village level vm or guild level gm
// ---- made-up tables: every rule in isolation --------------------------
const T = {
  // A: +1 at 10 and 15, +2 at 20; -1 at -10 and -15, -2 at -20. B: one skill each way. C: only from 15.
  skills: makeSkills([[2, 4, 3, 3, 1, 1, 2], [3, 6, 6, 6, 5, 5, 5], [4, 0, 0, 0, 0, 7, 7]],
    { 1: "A+1", 2: "A+2", 3: "A-1", 4: "A-2", 5: "B+1", 6: "B-1", 7: "C+1" }),
  armor: {
    head: { 1: { n: "H", r: 1, c: 0, g: 0, s: 1, sk: [[2, 4]], res: [1, 0, 0, 0, 0], d: [5, 9], k: 0, a: A(1, 1) },
            2: { n: "Hgun", r: 1, c: 2, g: 0, s: 0, sk: [], res: [0, 0, 0, 0, 0], d: [1, 2], k: 2, a: A(0, 9) } },
    chest: { 1: { n: "C", r: 1, c: 0, g: 0, s: 2, sk: [[2, 3], [3, -2]], res: [0, 2, 0, 0, 0], d: [6, 10], k: 0, a: A(1, 1) } },
    arms: { 1: { n: "Torso arms", r: 1, c: 0, g: 0, s: 0, sk: [], t: 1, res: [0, 0, 0, 0, 0], d: [3, 4], k: 0, a: A(1, 1) } },
    waist: { 1: { n: "Torso waist", r: 1, c: 0, g: 0, s: 0, sk: [], t: 1, res: [0, 0, 0, 0, 0], d: [3, 4], k: 1, a: A(0, 7) } },
    legs: { 1: { n: "L", r: 1, c: 1, g: 2, s: 3, sk: [[2, 1], [3, -4]], res: [0, 0, 0, 0, -1], d: [2, 8], k: 0, a: A(1, 1) } },
  },
  decos: { 10: { n: "A1", s: 1, sk: [[2, 1], [3, -1]], a: A(1, 1) }, 11: { n: "A3", s: 2, sk: [[2, 3]], a: A(1, 1) }, 12: { n: "B5", s: 3, sk: [[3, 5], [4, -1]], a: A(8, 0) } },
};
const P = (id, decos) => ({ id, decos: decos || [] });
const Q = o => Object.assign({ want: [], cls: 1, gender: 2, weaponSlots: 0, village: 9, guild: 11, noNegative: false, pins: {}, exclude: [], owned: null }, o);

{ // plain sum, defence, resistances
  const r = SSEngine.compute({ weapon: { slots: 0, decos: [] }, pieces: { head: P(1), chest: P(1), arms: null, waist: null, legs: null } }, T);
  ok(r.treePoints[2] === 7 && r.treePoints[3] === -2, "plain sum");
  ok(r.defense[0] === 11 && r.defense[1] === 19, "defence");
  ok(r.res.join() === "1,2,0,0,0", "resistances");
  ok(r.active.length === 0 && r.torsoCount === 0, "nothing active at 7");
}
{ // one Torso Inc doubles the chest and its decorations; two triple them
  const one = SSEngine.compute({ weapon: { slots: 0, decos: [] }, pieces: { head: P(1), chest: P(1, [11]), arms: P(1), waist: null, legs: null } }, T);
  ok(one.treePoints[2] === 4 + 2 * (3 + 3), "Torso Inc x2 with chest decoration");
  ok(one.treePoints[3] === -4, "Torso Inc doubles negatives too");
  const two = SSEngine.compute({ weapon: { slots: 0, decos: [] }, pieces: { head: P(1), chest: P(1, [10, 10]), arms: P(1), waist: P(1), legs: null } }, T);
  ok(two.treePoints[2] === 4 + 3 * (3 + 2), "two Torso Inc triple");
  ok(two.treePoints[3] === 3 * (-2 - 2), "two Torso Inc triple the negatives");
  ok(two.active.some(a => a.name === "A+1") && two.active.some(a => a.name === "B-1"), "activation both ways");
}
{ // ladders: highest positive reached, deepest negative reached
  const r = SSEngine.compute({ weapon: { slots: 3, decos: [12] }, pieces: { head: P(1, [10]), chest: P(1, [11]), arms: P(1), waist: P(1), legs: P(1, [11, 10]) } }, T);
  // A: 4+1 + 3*(3+3) + 1+3+1 = 28 ; B: -1 + 3*(-2) + -4 -1 + 5 = -7
  ok(r.treePoints[2] === 28 && r.treePoints[3] === -7, "full set sum");
  ok(r.active.length === 1 && r.active[0].name === "A+2", "highest step only");
  ok(r.spare === 0 && r.problems.length === 0, "slots all used, legal");
}
{ // slot overuse and unknown ids are problems
  const r = SSEngine.compute({ weapon: { slots: 1, decos: [11] }, pieces: { head: P(1, [10, 10]), chest: P(9), arms: null, waist: null, legs: null } }, T);
  ok(r.problems.length === 3, "weapon overfull, head overfull, unknown chest");
}
{ // verify: each way a set can fail the query
  const b = { weapon: { slots: 0, decos: [] }, pieces: { head: P(1, [10]), chest: P(1, [11]), arms: P(1), waist: null, legs: P(1) } };
  const v = q => SSEngine.verify(b, Q(q), T);
  ok(v({ want: [[2, 10]] }).ok, "meets A+1");
  ok(!v({ want: [[2, 20]] }).ok, "does not meet A+2");
  // B is -1 + 2*(-2) + -4 = -9: one short of B-1, so no negative skill yet.
  ok(v({ want: [[2, 10]], noNegative: true }).ok, "B at -9 is not a negative skill");
  const b10 = { weapon: { slots: 0, decos: [] }, pieces: { head: P(1, [10]), chest: P(1, [11]), arms: P(1), waist: null, legs: P(1, [10]) } };
  ok(SSEngine.compute(b10, T).treePoints[3] === -10, "one more jewel puts B on -10");
  ok(!SSEngine.verify(b10, Q({ want: [[2, 10]], noNegative: true }), T).ok, "B-1 is active at -10");
  ok(!v({ want: [[2, 10]], cls: 2 }).ok, "legs are Blademaster");
  ok(!v({ want: [[2, 10]], gender: 1 }).ok, "legs are Female");
  ok(!v({ want: [[2, 10]], exclude: ["head-1"] }).ok, "excluded head");
  ok(v({ want: [[2, 10]], exclude: ["head-1"], pins: { head: 1 } }).ok, "a pin outranks an exclusion");
  ok(!v({ want: [[2, 10]], pins: { head: 2 } }).ok, "pinned head is another piece");
  ok(!v({ want: [[2, 10]], owned: { armor: { head: [1], chest: [1], arms: [1], legs: [] }, decos: { 10: 1, 11: 1 } } }).ok, "legs not owned");
  ok(!v({ want: [[2, 10]], owned: { armor: { head: [1], chest: [1], arms: [1], legs: [1] }, decos: { 10: 1 } } }).ok, "jewel not owned");
  ok(v({ want: [[2, 10]], owned: { armor: { head: [1], chest: [1], arms: [1], legs: [1] }, decos: { 10: 1, 11: 1 } } }).ok, "all owned");
  const w = { weapon: { slots: 0, decos: [] }, pieces: { head: P(1), chest: null, arms: null, waist: P(1), legs: null } };
  // The waist is made from Guild High 7 stars: no village level unlocks it.
  ok(!SSEngine.verify(w, Q({ village: 0, guild: 6 }), T).ok && SSEngine.verify(w, Q({ village: 0, guild: 7 }), T).ok, "guild star limit");
  ok(!SSEngine.verify(w, Q({ village: 9, guild: 6 }), T).ok, "village level does not unlock a guild-only piece");
  const h = { weapon: { slots: 0, decos: [] }, pieces: { head: P(1), chest: null, arms: null, waist: null, legs: null } };
  ok(SSEngine.verify(h, Q({ village: 1, guild: 0 }), T).ok && SSEngine.verify(h, Q({ village: 0, guild: 1 }), T).ok, "a 1-star piece on either track");
  ok(!SSEngine.verify(h, Q({ village: 0, guild: 0 }), T).ok, "nothing with no quest level at all");
  const j = { weapon: { slots: 3, decos: [12] }, pieces: { head: null, chest: null, arms: null, waist: null, legs: null } };
  ok(!SSEngine.verify(j, Q({ weaponSlots: 3, village: 7, guild: 11 }), T).ok && SSEngine.verify(j, Q({ weaponSlots: 3, village: 8, guild: 0 }), T).ok, "village star limit on a decoration");
  const u = { weapon: { slots: 0, decos: [] }, pieces: { head: P(2), chest: null, arms: null, waist: null, legs: null } };
  ok(SSEngine.verify(u, Q({ cls: 2 }), T).ok && !SSEngine.verify(u, Q({ cls: 2, guild: 8 }), T).ok, "rank limit on a G piece");
}
{ // armor with no smithy recipe (u: 1): failed only when the query turns it off, and not when pinned
  const TU = Object.assign({}, T, { armor: Object.assign({}, T.armor, { head: { 1: Object.assign({}, T.armor.head[1], { u: 1 }) } }) });
  const b = { weapon: { slots: 0, decos: [] }, pieces: { head: P(1), chest: P(1), arms: null, waist: null, legs: null } };
  ok(SSEngine.verify(b, Q({}), TU).ok && SSEngine.verify(b, Q({ uncraftable: true }), TU).ok, "uncraftable armor passes when the option is on or missing");
  const off = SSEngine.verify(b, Q({ uncraftable: false }), TU);
  ok(!off.ok && off.fails.length === 1 && off.fails[0].startsWith("H:"), "uncraftable armor fails with the option off, and only that piece");
  ok(SSEngine.verify(b, Q({ uncraftable: false, pins: { head: 1 } }), TU).ok, "a pinned uncraftable piece passes with the option off");
  ok(!SSEngine.verify(b, Q({ uncraftable: false, pins: { chest: 1 } }), TU).ok, "a pin on another part does not exempt it");
  ok(SSEngine.verify(b, Q({ uncraftable: false }), T).ok, "craftable armor passes with the option off");
}

{ // the ladder's steps and the first total that gives each skill
  const one = pts => SSEngine.compute({ weapon: { slots: 0, decos: [] }, pieces: { head: { id: 1, decos: [] }, chest: null, arms: null, waist: null, legs: null } },
    Object.assign({}, T, { armor: Object.assign({}, T.armor, { head: { 1: { n: "x", r: 1, c: 0, g: 0, s: 0, sk: [[2, pts], [4, pts]], res: [0, 0, 0, 0, 0], d: [1, 1], k: 0 } } }) })).active;
  const names = pts => one(pts).map(a => `${a.name}@${a.threshold}`).join(",");
  ok(names(9) === "" && names(-9) === "", "nothing inside -9..9");
  ok(names(10) === "A+1@10", "A+1 at 10; C has no skill at 10");
  ok(names(15) === "C+1@15,A+1@10" || names(15) === "A+1@10,C+1@15", "15: still A+1 (first given at 10), and C+1");
  ok(names(20).includes("A+2@20") && names(20).includes("C+1@15"), "20: A+2, and C+1 still first given at 15");
  ok(names(-10) === "A-1@-10" && names(-15) === "A-1@-10" && names(-20) === "A-2@-20", "negative steps");
}
{ // the six-skill limit: rising tree order, and an entry with no skill still takes a place
  const rows = [], names = {};
  for (let t = 2; t <= 9; t++) { rows.push([t, 0, 0, t === 3 ? 0 : 100 + t, t, t, t]); names[t] = "S" + t; names[100 + t] = "N" + t; }
  const sk = makeSkills(rows, names);
  const piece = pairs => ({ weapon: { slots: 0, decos: [] }, pieces: { head: { id: 1, decos: [] }, chest: null, arms: null, waist: null, legs: null } });
  const run = pairs => SSEngine.compute(piece(), { skills: sk, decos: {}, armor: { head: { 1: { n: "x", r: 1, c: 0, g: 0, s: 0, sk: pairs, res: [0, 0, 0, 0, 0], d: [1, 1], k: 0 } }, chest: {}, arms: {}, waist: {}, legs: {} } });
  const seven = run([2, 3, 4, 5, 6, 7, 8].map(t => [t, 10]));
  ok(seven.active.length === 6 && !seven.active.some(a => a.tree === 8), "seven trees at 10: the seventh (highest tree id) is lost");
  ok(seven.lost.length === 1 && seven.lost[0].name === "S8" && seven.entries === 7, "the lost skill is reported");
  const neg = run([[2, -10], [4, 10], [5, 10], [6, 10], [7, 10], [8, 10], [9, 10]]);
  ok(neg.active.some(a => a.name === "N2") && neg.lost.length === 1 && neg.lost[0].name === "S9", "a negative skill takes a place too");
  const phantom = run([[3, -10], [4, 10], [5, 10], [6, 10], [7, 10], [8, 10], [9, 10]]);
  ok(phantom.active.length === 5 && phantom.lost.length === 1 && phantom.lost[0].name === "S9", "a tree at -10 with no skill there still takes a place");
  const v = SSEngine.verify(piece(), { want: [[9, 10]], cls: 1, gender: 1, weaponSlots: 0, village: 9, guild: 11, noNegative: false, pins: {}, exclude: [], owned: null },
    { skills: sk, decos: {}, armor: { head: { 1: { n: "x", r: 1, c: 0, g: 0, s: 0, sk: [[3, -10], [4, 10], [5, 10], [6, 10], [7, 10], [8, 10], [9, 10]], res: [0, 0, 0, 0, 0], d: [1, 1], k: 0, a: A(1, 1) } }, chest: {}, arms: {}, waist: {}, legs: {} } });
  ok(v.ok && v.limited.length === 1 && v.limited[0] === 9, "verify passes a wanted skill past the limit and names it");
}

// ---- real data: shape and a set totalled by hand ------------------------
{
  let n = 0;
  for (const s of SSEngine.SLOTS) n += Object.keys(DATA.armor[s]).length;
  ok(n === 2052, `2052 armor pieces (${n})`);
  ok(Object.keys(DATA.decos).length === 168, "168 decorations");
  let nu = 0;
  for (const s of SSEngine.SLOTS) for (const a of Object.values(DATA.armor[s])) if (a.u !== undefined) { ok(a.u === 1, `${a.n}: u is 1 or absent`); nu++; }
  ok(nu > 0, `some armor is marked as having no smithy recipe (${nu})`);
  ok(Object.keys(DATA.skills.steps).length === 98 && Object.keys(DATA.skills.names).length === 217, "98 ladder rows, 217 activated skills");
  ok(DATA.skills.MAX_ACTIVE === 6 && DATA.skills.STEP_AT.join() === "-20,-15,-10,10,15,20", "the game's steps and limit");
  const byName = (slot, name, cls) => Number(Object.keys(DATA.armor[slot]).find(id => DATA.armor[slot][id].n === name && (cls == null || DATA.armor[slot][id].c === cls)));
  const tree = name => Number(Object.keys(DATA.skills.trees).find(t => DATA.skills.trees[t] === name));
  const lad = name => DATA.skills.active[tree(name)].map(l => `${l[0]} ${l[1]}`).join("; ");
  ok(lad("Fire Res") === "15 Fire Res +10; 10 Fire Res +5; -10 Fire Res -5; -15 Fire Res -10", "Fire Res ladder: " + lad("Fire Res"));
  ok(lad("Guard") === "20 Guard +2; 10 Guard +1; -10 Guard -1; -15 Guard -2", "Guard ladder: " + lad("Guard"));
  ok(lad("Fatigue") === "10 Fatigue Cancellation", "Fatigue ladder");
  ok(lad("Attack") === "20 Attack Up (Large); 15 Attack Up (Medium); 10 Attack Up (Small); -10 Attack Down (Small); -15 Attack Down (Medium); -20 Attack Down (Large)", "Attack ladder");
  // Obituary Brasso (Gunner, male): Evade 2, Spc Attack 2, Gathering 3, Cold Res -2, 1 slot.
  const brasso = DATA.armor.arms[byName("arms", "Obituary Brasso", 2)];
  ok(brasso && brasso.s === 1 && brasso.g === 1 && JSON.stringify(brasso.sk) === JSON.stringify([[tree("Evade"), 2], [tree("Spc Attack"), 2], [tree("Gathering"), 3], [tree("Cold Res"), -2]]), "Obituary Brasso record");
  // Black Belt Vambraces carry Torso Inc and nothing else.
  const bb = DATA.armor.arms[byName("arms", "Black Belt Vambraces")];
  ok(bb && bb.t === 1 && bb.sk.length === 0 && bb.s === 0, "Black Belt Vambraces is a Torso Inc piece");
  const r = SSEngine.compute({ weapon: { slots: 0, decos: [] }, pieces: { head: null, chest: null, arms: P(byName("arms", "Obituary Brasso", 2)), waist: null, legs: P(byName("legs", "Green Pants")) } }, DATA);
  ok(r.treePoints[tree("Gathering")] === 6, "Gathering 3 + 3");
}
done("test-engine");
