// build-data.mjs — builds docs/data/*.js for the MHFU Equipment Set Finder.
//
//   node scripts/build-data.mjs [--out <dir>] [--rom <dir>] [--lookup <dir>]
//
// SOURCES
//   mh-rom-tools/out/fu   armor.json, decorations.json, skills.json — read from
//                         the US game (ULUS10391). The source of every piece,
//                         slot count and skill point in the app.
//   scripts/ladder.json   the game's points -> activated skill table and the
//                         six-skill limit, read by scripts/read_ladder.py
//                         (the reads are listed there).
//   MHFU LookUp           armor_sets.json (rank per set) and armor_skills.json
//                         (the picker's categories). Its community ladders are
//                         only compared with the game's; the report lists
//                         where they differ.
//
// CHECKS (any failure stops the build, nothing is written)
//   - the ladder was read from the same BOOT.BIN as the ROM bundle;
//   - every ROM piece that the LookUp also has carries the same skills and
//     slots there (the LookUp's values were re-read from each piece's own
//     record on 2026-11-21, by other code);
//   - every decoration agrees with the LookUp on skills and slot cost.
// The report (docs/data/build-report.txt) lists what could not be cross-checked.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildRanks, SET_RANK, NOWHERE, itemName, encode, withTop, any, same, firstVillage, firstGuild } from "./ranks.mjs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const OUT = arg("--out", join(ROOT, "docs", "data"));
const ROM = arg("--rom", "C:/Coding Repos/mh-rom-tools/out/fu");
const LOOKUP = arg("--lookup", "C:/Coding Repos/MHFU App - Beta/web/public/data");
const json = (dir, f) => JSON.parse(readFileSync(join(dir, f), "utf8"));

const romArmor = json(ROM, "armor.json");
const romDecos = json(ROM, "decorations.json");
const romTrees = json(ROM, "skills.json").trees;
const manifest = json(ROM, "manifest.json");
const luSkills = json(LOOKUP, "armor_skills.json");
const luSets = json(LOOKUP, "armor_sets.json");
const luDecos = json(LOOKUP, "decorations.json");
const ladder = JSON.parse(readFileSync(join(ROOT, "scripts", "ladder.json"), "utf8"));

const errors = [];
const report = [];
const TORSO = 1; // ROM tree id of Torso Inc

// The LookUp spells six trees differently from the game's own table.
const LU_NAME = {
  "NormalS Up": "NormS Up", "All Resist": "All Res", "ThunderRes": "Thunder Res",
  "Capacity": "Capacity Up", "Edgemaster": "EdgeMaster", "AntiFirDrg": "AntiFireDrg",
};
const treeId = new Map(romTrees.map(t => [t.name, t.id]));
const luByName = new Map(luSkills.map(s => [s.name, s]));
const luToRom = new Map(); // LookUp tree name -> ROM id

// ---- skills -----------------------------------------------------------
// steps[tree] = the skill id at <=-20, <=-15, <=-10, >=10, >=15, >=20 (the
// game's row); active[tree] = [[points, name], ...] one entry per distinct
// skill, at the first total that gives it, highest first.
const STEP_AT = [-20, -15, -10, 10, 15, 20];
const skills = { TORSO, MAX_ACTIVE: ladder.source.max_active, STEP_AT, trees: {}, steps: {}, names: ladder.names, active: {}, cats: {} };
if (ladder.source.boot_sha256 !== manifest.rom["BOOT.BIN sha256"]) errors.push("ladder.json was read from a different BOOT.BIN than the ROM bundle");
const ladderRow = new Map(ladder.rows.map(r => [r[0], r.slice(1)]));
const ladderDiffs = [];
for (const t of romTrees) {
  skills.trees[t.id] = t.name;
  const lu = luByName.get(LU_NAME[t.name] || t.name);
  if (!lu) { errors.push(`tree ${t.id} ${t.name}: not in the LookUp`); continue; }
  luToRom.set(lu.name, t.id);
  if (t.id === TORSO) continue; // a flag, not a ladder
  const row = ladderRow.get(t.id);
  if (!row) { errors.push(`tree ${t.id} ${t.name}: no row in the game's table`); continue; }
  if (ladder.trees[t.id] !== t.name) errors.push(`tree ${t.id}: ${t.name} here, ${ladder.trees[t.id]} in ladder.json`);
  skills.steps[t.id] = row;
  const lad = [];
  for (const k of [3, 4, 5]) if (row[k] && row[k] !== (k > 3 ? row[k - 1] : 0)) lad.push([STEP_AT[k], ladder.names[row[k]]]);
  for (const k of [2, 1, 0]) if (row[k] && row[k] !== (k < 2 ? row[k + 1] : 0)) lad.push([STEP_AT[k], ladder.names[row[k]]]);
  lad.sort((a, b) => b[0] - a[0]);
  skills.active[t.id] = lad;
  for (const c of lu.categories || []) (skills.cats[c] = skills.cats[c] || []).push(t.id);
  // Compare the LookUp's ladder: same thresholds? (Names are spelled differently; only the points are compared.)
  const mine = lad.map(l => l[0]).join(" ");
  const theirs = lu.levels.map(l => l.points).sort((a, b) => b - a).join(" ");
  if (mine !== theirs) ladderDiffs.push(`${t.name}: game [${lad.map(l => `${l[0]} ${l[1]}`).join("; ")}]  LookUp [${lu.levels.map(l => `${l.points} ${l.name}`).join("; ")}]`);
}
if (luToRom.size !== 99) errors.push(`expected 99 trees joined, got ${luToRom.size}`);
if (ladder.rows.length !== 98) errors.push(`expected 98 ladder rows, got ${ladder.rows.length}`);
for (let i = 1; i < ladder.rows.length; i++) if (ladder.rows[i][0] <= ladder.rows[i - 1][0]) errors.push("ladder rows are not in rising tree order");

// ---- armor ------------------------------------------------------------
const CLASS = { Both: 0, Blademaster: 1, Gunner: 2 };
const GENDER = { Both: 0, Male: 1, Female: 2 };
const RANK = { Low: 0, High: 1, G: 2 };
const norm = s => s.replace(/\s+/g, " ").trim();
// ROM names the LookUp spells differently (same piece: same slot, class, skills).
const LU_PIECE = {
  "RedGuildGuard Tights": "Red GuildGuardTights",
  "PuppetMaster Gloves": "Puppet Master Gloves",
  "BlackBeltVambracesX": "BlackBeltVambraces X",
};
const luIdx = new Map();
let luCount = 0;
for (const s of luSets) for (const v of s.variants) for (const p of v.pieces) {
  luCount++;
  const rec = { p, v, s, hit: false };
  for (const nm of new Set([p.name_male, p.name_female].filter(Boolean))) {
    const k = `${p.slot}|${norm(nm)}|${v.class_type}`;
    (luIdx.get(k) || luIdx.set(k, []).get(k)).push(rec);
  }
}
const sig = (pairs, slots) => pairs.map(([t, n]) => `${t}:${n}`).sort().join(",") + `|${slots}`;

const armor = { head: {}, chest: {}, arms: {}, waist: {}, legs: {} };
let nPieces = 0, nChecked = 0;
const pieceMats = new Map();
const pieceRecipe = new Map(); // piece -> [[material, quantity], ...]
const noRank = [], unmatched = [];
for (const e of romArmor) {
  const [slot, idStr] = e.id.split("-");
  const id = Number(idStr);
  const p = e.pieces[0];
  if (e.pieces.length !== 1 || !armor[slot]) { errors.push(`${e.id}: unexpected shape`); continue; }
  const name = norm(e.name);
  if (!name) { report.push(`skipped (no name): ${e.id}`); continue; }
  const sk = [];
  let torso = false;
  for (const [tn, pts] of p.skills) {
    const t = treeId.get(tn);
    if (!t) { errors.push(`${e.id} ${name}: unknown tree ${tn}`); continue; }
    if (t === TORSO) { torso = true; continue; }
    sk.push([t, pts]);
  }
  if (torso && (sk.length || p.slots)) errors.push(`${e.id} ${name}: Torso Inc piece with other skills or slots`);
  if (!(p.slots >= 0 && p.slots <= 3)) errors.push(`${e.id} ${name}: slots ${p.slots}`);
  if (CLASS[e.class] === undefined || GENDER[e.gender] === undefined) errors.push(`${e.id}: class/gender ${e.class}/${e.gender}`);

  // Cross-check against the LookUp, and take the set's rank from it.
  const luName = LU_PIECE[name] || name;
  let hits = luIdx.get(`${slot}|${luName}|${e.class}`);
  if (!hits) for (const c of ["Both", "Blademaster", "Gunner"]) { hits = hits || luIdx.get(`${slot}|${luName}|${c}`); }
  let rank = null, mats = null, recipe = null;
  if (hits) {
    const mine = sig(torso ? [[TORSO, 1]] : sk, p.slots);
    const same = hits.filter(h => sig(h.p.skills.map(x => {
      const t = luToRom.get(x.skill_name);
      return [t, t === TORSO ? 1 : x.points];
    }), h.p.slots) === mine);
    if (!same.length) errors.push(`${e.id} ${name}: ROM ${mine} differs from the LookUp`);
    else {
      nChecked++;
      for (const h of same) h.hit = true;
      mats = same.map(h => h.p.materials.map(m => m.name));
      recipe = same[0].p.materials.map(m => [m.name, m.qty]);
      const ranks = new Set(same.map(h => RANK[h.s.rank]));
      if (ranks.size === 1) rank = [...ranks][0];
      else errors.push(`${e.id} ${name}: LookUp gives ${ranks.size} ranks`);
    }
  } else unmatched.push(`${e.id} ${name} (${e.class}, ${e.gender}, rare ${e.rarity})`);
  if (rank === null) {
    // Not in the LookUp: no rank is known. Rarity settles it only where every
    // LookUp set of that rarity has one rank; otherwise the piece is left
    // without a rank and the app keeps it out of any rank-limited search.
    noRank.push(`${e.id} ${name} (rare ${e.rarity})`);
  }
  const d = e.defense;
  armor[slot][id] = {
    n: name, r: e.rarity, c: CLASS[e.class], g: GENDER[e.gender], s: p.slots,
    sk, ...(torso ? { t: 1 } : {}), res: e.res, d: [d[0], d[d.length - 1]], k: rank,
  };
  pieceMats.set(armor[slot][id], mats);
  pieceRecipe.set(armor[slot][id], recipe);
  nPieces++;
}
// Rank from rarity, only where the LookUp's sets of that rarity all agree.
const rarityRanks = {};
for (const s of luSets) (rarityRanks[s.rarity] = rarityRanks[s.rarity] || new Set()).add(RANK[s.rank]);
let guessed = 0;
for (const slot of Object.keys(armor)) for (const a of Object.values(armor[slot])) {
  if (a.k !== null) continue;
  const rs = rarityRanks[a.r];
  if (rs && rs.size === 1) { a.k = [...rs][0]; a.kr = 1; guessed++; }
}

// ---- when each piece can be made (see ranks.mjs) -----------------------
// a: ten base-13 digits, one per village level 0..9 (0 none, 1-6 Elder, 7-9
// Nekoht): the least guild level (0 none, 1-5 Low, 6-8 High, 9-11 G1-G3)
// that unlocks the piece at that village level; c = not at any guild level.
// With both tracks finished (village 9, guild 11) every piece is searched.
const ranks = buildRanks(LOOKUP);
let nUncraftable = 0;
const rankNotes = { derived: 0, fellBack: 0, setOnly: 0, none: 0, unknown: new Map(), differ: [] };
for (const slot of Object.keys(armor)) for (const a of Object.values(armor[slot])) {
  const mats = pieceMats.get(a);
  let reg;
  // u: 1 — no smithy recipe is known for the piece (the LookUp lists no
  // materials for it, or does not have it). The page's "Uncraftable armor"
  // option leaves these out of a search.
  if (!(mats && mats[0].length)) { a.u = 1; nUncraftable++; }
  if (mats && mats[0].length) {
    const rs = mats.map(m => ranks.ofMaterials(m, a.k));
    if (rs.some(r => !same(r.a, rs[0].a))) rankNotes.differ.push(a.n);
    const r = rs[0];
    for (const u of r.unknown) rankNotes.unknown.set(u, (rankNotes.unknown.get(u) || 0) + 1);
    if (r.unknown.length) rankNotes.fellBack++; else rankNotes.derived++;
    reg = r.a;
  } else if (a.k !== null) { reg = SET_RANK[a.k]; rankNotes.setOnly++; }
  else { reg = NOWHERE; rankNotes.none++; }
  a.a = encode(withTop(reg));
  a.v = firstVillage(reg); a.h = firstGuild(reg); // first level on each track alone, 0 = never
}
const luMissed = [];
for (const recs of luIdx.values()) for (const r of recs) if (!r.hit && !luMissed.includes(r)) luMissed.push(r);

// ---- decorations ------------------------------------------------------
const decos = {};
const decoUnknown = new Map();
const luDecoByName = new Map(luDecos.map(d => [norm(d.name), d]));
const LU_DECO = { "DragonslyrJewel": "DragonSlyrJewel", "ColdBreezeJewel": "ColdBreeze Jewel" };
for (const d of romDecos) {
  const sk = d.skills.map(([tn, pts]) => [treeId.get(tn), pts]);
  if (sk.some(x => !x[0] || x[0] === TORSO)) errors.push(`deco ${d.name}: bad tree`);
  if (!(d.slots >= 1 && d.slots <= 3)) errors.push(`deco ${d.name}: slots ${d.slots}`);
  const lu = luDecoByName.get(LU_DECO[norm(d.name)] || norm(d.name));
  if (!lu) errors.push(`deco ${d.name}: not in the LookUp`);
  else if (sig(sk, d.slots) !== sig(lu.skill_effects.map(x => [luToRom.get(x.skill_name), x.points]), lu.slot_cost))
    errors.push(`deco ${d.name}: differs from the LookUp`);
  // Any one recipe will do. A material with no source found does not hold a
  // decoration back (there is no set rank to fall back on); it is reported.
  let avail = NOWHERE;
  for (const rec of (lu && lu.recipes) || []) {
    const names = rec.map(m => itemName(String(m).replace(/^\d+\s+/, "")));
    const known = names.filter(n => ranks.regions.get(n));
    for (const n of names) if (!ranks.regions.get(n)) decoUnknown.set(n, (decoUnknown.get(n) || 0) + 1);
    avail = any(avail, ranks.ofMaterials(known, null).a);
  }
  decos[d.id] = { n: norm(d.name), s: d.slots, sk, a: encode(withTop(avail)) };
}
if (Object.keys(decos).length !== 168) errors.push(`expected 168 decorations, got ${Object.keys(decos).length}`);

// ---- materials --------------------------------------------------------
// What each piece is made from at the smithy: materials[part][id] is a flat
// list of item index, quantity, item index, quantity ...; items[] holds the
// names. The page shows it on a result; the search does not read it.
const materials = { items: [] };
{
  const idx = new Map();
  for (const slot of Object.keys(armor)) {
    materials[slot] = {};
    for (const [id, a] of Object.entries(armor[slot])) {
      const rec = pieceRecipe.get(a);
      if (!rec || !rec.length) continue;
      const flat = [];
      for (const [n, q] of rec) {
        const name = norm(n);
        if (!name || !(q > 0)) errors.push(`${a.n}: material ${n} x${q}`);
        if (!idx.has(name)) { idx.set(name, materials.items.length); materials.items.push(name); }
        flat.push(idx.get(name), q);
      }
      materials[slot][id] = flat;
    }
  }
}

// ---- report and output ------------------------------------------------
report.unshift(
  `ROM bundle made ${manifest.made}; BOOT.BIN ${manifest.rom["BOOT.BIN sha256"].slice(0, 16)}`,
  `armor pieces: ${nPieces} (ROM entries ${romArmor.length}); cross-checked against the LookUp: ${nChecked}`,
  `LookUp pieces: ${luCount}; with no ROM piece matched: ${luMissed.length}`,
  `decorations: ${Object.keys(decos).length}, all cross-checked`,
  `trees: ${Object.keys(skills.trees).length}; ladders (the game's table ${ladder.source.table}): ${Object.keys(skills.active).length}; activated skills: ${Object.keys(ladder.names).length}`,
  `rank from the LookUp's set: ${nPieces - noRank.length}; from rarity alone: ${guessed}; no rank: ${noRank.length - guessed}`,
  `small monsters: ${ranks.smalls.length}; gathering areas no listed quest is set in: ${ranks.quiet.join(", ")}`,
  `no smithy recipe (u: 1, the Uncraftable armor option): ${nUncraftable}`,
  `made-when (village / guild): every material sourced ${rankNotes.derived}; a material fell back to the set's rank ${rankNotes.fellBack}; set rank only ${rankNotes.setOnly}; nothing known ${rankNotes.none}`,
  "",
  `-- armor materials with no source in the LookUp's quest, monster or gathering data (${rankNotes.unknown.size}); the set's rank is used --`,
  ...[...rankNotes.unknown].sort((x, y) => y[1] - x[1]).map(x => `${x[0]}: ${x[1]} pieces`),
  "",
  `-- decoration materials with no source (${decoUnknown.size}); they do not hold a decoration back --`,
  ...[...decoUnknown].map(x => `${x[0]}: ${x[1]}`),
  ...(rankNotes.differ.length ? ["", `-- pieces whose LookUp entries give different materials (${rankNotes.differ.length}) --`, ...rankNotes.differ] : []),
  "",
  `-- ROM pieces the LookUp does not have (${unmatched.length}) --`, ...unmatched,
  "",
  `-- LookUp pieces no ROM piece matched (${luMissed.length}) --`,
  ...luMissed.map(r => `${r.p.slot} ${r.p.name_male} / ${r.p.name_female} (${r.v.class_type})`),
  "",
  `-- trees where the LookUp's ladder has other thresholds than the game's (${ladderDiffs.length}) --`, ...ladderDiffs,
  "",
);
if (errors.length) {
  console.error(`BUILD FAILED: ${errors.length} problem(s)`);
  for (const e of errors.slice(0, 80)) console.error("  " + e);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
const emit = (file, name, obj) =>
  writeFileSync(join(OUT, file), `// Generated by scripts/build-data.mjs — do not edit.\nwindow.${name} = ${JSON.stringify(obj)};\n`
    .replace("window.", "(typeof window !== \"undefined\" ? window : globalThis)."));
emit("skills.js", "SS_SKILLS", skills);
emit("armor.js", "SS_ARMOR", armor);
emit("decos.js", "SS_DECOS", decos);
emit("materials.js", "SS_MATERIALS", materials);
writeFileSync(join(OUT, "build-report.txt"), report.join("\n") + "\n");
console.log(report.slice(0, 7).join("\n"));
console.log(`written to ${OUT}`);
