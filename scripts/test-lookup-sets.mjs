// test-lookup-sets.mjs — every full armor set of the MHFU LookUp, totalled by
// the checker, must activate the skills the LookUp lists for that set.
// (The LookUp's lists were worked out by its own code, not by this app.)
//   node scripts/test-lookup-sets.mjs [lookup data dir]
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DATA, SSEngine, ok, done } from "./load.mjs";

const DIR = process.argv[2] || "C:/Coding Repos/MHFU App - Beta/web/public/data";
if (!existsSync(join(DIR, "armor_sets.json"))) { console.log("LookUp data not found; skipped."); process.exit(0); }
const sets = JSON.parse(readFileSync(join(DIR, "armor_sets.json"), "utf8"));
const CLASS = { Both: 0, Blademaster: 1, Gunner: 2 };
const norm = s => s.replace(/\s+/g, " ").trim();
const ALIAS = { "Red GuildGuardTights": "RedGuildGuard Tights", "Puppet Master Gloves": "PuppetMaster Gloves", "BlackBeltVambraces X": "BlackBeltVambracesX" };
const index = {};
for (const slot of SSEngine.SLOTS) for (const [id, a] of Object.entries(DATA.armor[slot])) {
  const k = `${slot}|${a.n}`;
  (index[k] = index[k] || []).push({ id: Number(id), a });
}
// Sets where the LookUp's list is not what the pieces' own records give.
const KNOWN = {
  "Dark Akantor Armor Set (Blademaster)": "the five pieces total Artisan 10 (Sharpness +1) and no Sharpness points; the LookUp lists Sharp Sword",
  "Vespoid S Armor Set (Blademaster)": "the pieces total Paralysis 15, which the game's table gives Paralysis Negated; the LookUp lists Para Duration Halved",
  "Vespoid S Armor Set (Gunner)": "the pieces total Paralysis 15 (Paralysis Negated); the LookUp lists Para Duration Halved",
  "Hi-Metal S Armor Set (Blademaster)": "the pieces total Gunnery 15, which the game's table gives Gunnery King; the LookUp lists Gunnery Master",
  "Hi-Metal S Armor Set (Gunner)": "the pieces total Gunnery 15 (Gunnery King); the LookUp lists Gunnery Master",
  "Khezu D Armor Set (Blademaster)": "the same skills; the LookUp spells HealthRecItemsImpvrd",
  "Khezu D Armor Set (Gunner)": "the same skills; the LookUp spells HealthRecItemsImpvrd",
};
let n = 0, differ = 0;
for (const set of sets) for (const v of set.variants) {
  if (v.pieces.length !== 5) continue;
  const build = { weapon: { slots: 0, decos: [] }, pieces: {} };
  let found = true;
  for (const p of v.pieces) {
    const name = norm(p.name_male);
    const list = index[`${p.slot}|${ALIAS[name] || name}`] || [];
    const hit = list.find(x => x.a.c === CLASS[v.class_type]) || list[0];
    if (!hit) { found = false; break; }
    build.pieces[p.slot] = { id: hit.id, decos: [] };
  }
  if (!found) { ok(false, `${set.name} (${v.class_type}): a piece was not found`); continue; }
  // The LookUp spells a few skills its own way ("[x2]", "Lv1"); compare the
  // letters, digits and signs only.
  const canon = x => x.replace(/×/g, "x").toLowerCase().replace(/[^a-z0-9+\-%]/g, "");
  const r = SSEngine.compute(build, DATA);
  const mine = r.active.map(a => canon(a.name)).sort();
  const theirs = v.activated_skills.filter(x => x !== "Torso Up" && x !== "No Skill").map(canon).sort();
  n++;
  const label = `${set.name} (${v.class_type})`;
  if (JSON.stringify(mine) === JSON.stringify(theirs)) { ok(true, ""); continue; }
  differ++;
  const why = KNOWN[label];
  if (why) console.log(`known difference, ${label}: ${why}`);
  ok(!!why, `${label}: checker [${r.active.map(a => a.name)}] LookUp [${v.activated_skills}]`);
}
console.log(`${n} full sets compared, ${differ} differ`);
done("test-lookup-sets");
