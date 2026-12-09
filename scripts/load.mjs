// load.mjs — loads the browser scripts into Node for the tests.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
for (const f of ["data/skills.js", "data/armor.js", "data/decos.js", "engine.js", "search.js", "guard.js"])
  require("../docs/" + f);
export const DATA = { armor: globalThis.SS_ARMOR, decos: globalThis.SS_DECOS, skills: globalThis.SS_SKILLS };
export const { SSEngine, SSSearch, SSGuard } = globalThis;
// A made-up skills table in the built shape, from rows of
// [tree, id<=-20, id<=-15, id<=-10, id>=10, id>=15, id>=20] and id -> name.
export function makeSkills(rows, names, stepAt, maxActive) {
  const AT = stepAt || [-20, -15, -10, 10, 15, 20];
  const sk = { TORSO: 1, MAX_ACTIVE: maxActive || 6, STEP_AT: AT, trees: {}, steps: {}, names, active: {}, cats: {} };
  for (const [tree, ...row] of rows) {
    sk.trees[tree] = "T" + tree;
    sk.steps[tree] = row;
    const lad = [];
    for (const k of [3, 4, 5]) if (row[k] && row[k] !== (k > 3 ? row[k - 1] : 0)) lad.push([AT[k], names[row[k]]]);
    for (const k of [2, 1, 0]) if (row[k] && row[k] !== (k < 2 ? row[k + 1] : 0)) lad.push([AT[k], names[row[k]]]);
    sk.active[tree] = lad.sort((a, b) => b[0] - a[0]);
  }
  return sk;
}
let failed = 0, passed = 0;
export function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; console.error("FAIL: " + msg); }
}
export function done(name) {
  console.log(`${name}: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
