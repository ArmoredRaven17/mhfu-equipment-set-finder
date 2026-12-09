// ranks.mjs — from which quest level can a piece of armor or a decoration be made?
//
// The game has two quest tracks:
//   Village  1-6 stars (Elder), 7-9 stars (Nekoht)            level 1..9
//   Guild    Low 1-5 stars, High 6-8 stars, G 1-3 stars       level 1..11
// A piece can be made once every one of its materials can be got, and a
// material may come from either track. This module works that out from the
// MHFU LookUp's data:
//
//   quests.json     each quest's track, star level, area, monsters and rewards
//   monsters.json   carve / break / capture tables per rank column, and the
//                   quests each large monster appears in
//   gathering.json  gathering nodes per area, low / high / g_rank
//   combos.json     a combination's result is available where both
//                   ingredients are
//
// NOT USED: quest_rewards.json. It gives one monster's quests the same list
// at every rank (Teostra's Guild High quests list ThckFireDrgnScl, a G Rank
// material), so it cannot say when a material first appears.
//
// A REGION answers "is it available to a hunter at village level v and guild
// level g?" for every pair. It is 10 numbers, one per village level 0..9: the
// least guild level that is enough at that village level (0 = none needed,
// NEVER = not at any guild level). Regions are joined with any() and all().
// In the data files a region is ten base-13 digits, e.g. "cccc666000".
//
// ASSUMPTIONS (stated in build-report.txt too):
//   - A monster's table column applies to the quests it appears in:
//       guild_low_12       Guild Low 1-2 stars
//       elder_guild_low    Village Elder; Guild Low (3 stars up where the
//                          monster also has a guild_low_12 column)
//       nekoht_guild_high  Village Nekoht; Guild High
//       g_rank             Guild G
//     Appearances come from quests.json (every quest's monster list) and
//     from the monster's own quest list in monsters.json. A large monster
//     in a delivery or survival quest counts only when the objective names
//     it. (Tigrex is in the 1-star delivery quest "Sinking Feeling".)
//   - A small monster (no quest list of its own in monsters.json) counts
//     from the first quest that lists it in a band; in a band where no quest
//     lists it, from that band's first level.
//   - A gathering column applies from the first quest set in that area:
//     low for Elder and Guild Low, high for Nekoht and Guild High, g_rank
//     for G. An area no listed quest is set in counts from the first level
//     of each of those.
//   - Event, Challenge, Treasure and Training quests are not counted.
//   - The farm, Trenya, the Veggie Elder and the shop are not counted: the
//     LookUp does not say when each of their items unlocks.
//   - A material with no source found falls back to the first level of the
//     rank of the armor's set in the LookUp (Low: Village 1 or Guild Low 1;
//     High: Village 7 or Guild High 6; G: Guild G1).
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const VMAX = 9, GMAX = 11, NEVER = 12;
// Available from village level vm (0 = never there) or guild level gm (0 = never there).
export function region(vm, gm) {
  const a = new Uint8Array(VMAX + 1);
  for (let v = 0; v <= VMAX; v++) a[v] = vm && v >= vm ? 0 : gm || NEVER;
  return a;
}
export const any = (a, b) => a.map((x, i) => Math.min(x, b[i]));
export const all = (a, b) => a.map((x, i) => Math.max(x, b[i]));
export const same = (a, b) => a.every((x, i) => x === b[i]);
export const NOWHERE = region(0, 0), ANYWHERE = new Uint8Array(VMAX + 1);
export const encode = a => Array.from(a, x => x.toString(13)).join("");
// With both tracks finished every piece is searched.
export const withTop = a => { const b = Uint8Array.from(a); b[VMAX] = Math.min(b[VMAX], GMAX); return b; };
// The first level a region opens at on one track alone (0 = never).
export const firstGuild = a => (a[0] <= GMAX ? a[0] : 0);
export const firstVillage = a => { for (let v = 1; v <= VMAX; v++) if (a[v] === 0) return v; return 0; };
export const SET_RANK = [region(1, 1), region(7, 6), region(0, 9)];

// quests.json category -> [track, level offset]
const CATEGORY = {
  village_low_rank_elder: ["V", 0], village_high_rank_nekoht: ["V", 0],
  guild_low_rank: ["G", 0], guild_high_rank: ["G", 0], guild_g_rank: ["G", 8],
};
// monsters.json quest entry rank -> [band, track, level offset]
const ENTRY = { Elder: ["E", "V", 0], Nekoht: ["N", "V", 0], Low: ["L", "G", 0], High: ["H", "G", 0], G: ["G", "G", 8] };
const BAND = { village_low_rank_elder: "E", village_high_rank_nekoht: "N", guild_low_rank: "L", guild_high_rank: "H", guild_g_rank: "G" };
const GATHER = { low: ["E", "L"], high: ["N", "H"], g_rank: ["G"] };
const FIRST = { E: region(1, 0), N: region(7, 0), L: region(0, 1), H: region(0, 6), G: region(0, 9) };

// "Tigrex Fang (2)", "Huskberry ×5" -> the item's name.
export const itemName = s => String(s).replace(/\s*\(\d+\)\s*$/, "").replace(/\s*[×x]\s*\d+\s*$/, "").replace(/\s+/g, " ").trim();
const at = (track, level) => (track === "V" ? region(level, 0) : region(0, level));

export function buildRanks(dir) {
  const json = f => JSON.parse(readFileSync(join(dir, f), "utf8"));
  const regions = new Map(), why = new Map();
  const add = (name, reg, src) => {
    const n = itemName(name);
    if (!n || same(reg, NOWHERE)) return false;
    const old = regions.get(n) || NOWHERE, now = any(old, reg);
    if (same(old, now)) return false;
    regions.set(n, now);
    (why.get(n) || why.set(n, []).get(n)).push(`${encode(reg)} ${src}`);
    return true;
  };

  // Quests: rewards; where each monster appears; when each area opens.
  const seen = new Map();  // monster -> { band: region }
  const areas = new Map(); // area -> { band: region }
  const note = (map, key, band, reg) => {
    const o = map.get(key) || map.set(key, {}).get(key);
    o[band] = o[band] ? any(o[band], reg) : reg;
  };
  const monsters = json("monsters.json");
  const isSmall = m => !((m.quests && m.quests.entries) || []).length;
  const smallNames = new Set(monsters.filter(isSmall).map(m => m.name));
  const allNames = monsters.map(m => m.name);
  // Does a large monster listed for a quest count as huntable in it? Yes in
  // a hunting quest (Hunt / Slay / Kill / Defend). In a delivery or survival
  // quest only when the objective names it, and not as part of a longer
  // monster name ("Azure Rathalos" is not "Rathalos").
  const objectives = new Map(); // "band|quest name" -> objective
  const target = (objective, name) => {
    const o = String(objective).toLowerCase(), n = name.toLowerCase();
    if (!/^(deliver|survive)/.test(o)) return true;
    if (!o.includes(n)) return false;
    return !allNames.some(x => x.length > name.length && x.toLowerCase().includes(n) && o.includes(x.toLowerCase()));
  };
  for (const cat of json("quests.json")) {
    const c = CATEGORY[cat.slug];
    if (!c) continue;
    for (const rank of cat.ranks) for (const q of rank.quests) {
      const reg = at(c[0], rank.stars + c[1]);
      for (const r of q.rewards || []) add(r, reg, `quest ${q.name}`);
      objectives.set(`${BAND[cat.slug]}|${q.name}`, q.objective);
      for (const m of q.monsters || [])
        if (smallNames.has(m) || target(q.objective, m)) note(seen, m, BAND[cat.slug] + (cat.slug === "guild_low_rank" && rank.stars <= 2 ? "12" : ""), reg);
      const area = String(q.area || "").replace(/\s*\(.*\)\s*$/, "").trim();
      if (area) note(areas, area, BAND[cat.slug], reg);
    }
  }

  // Monsters.
  const noQuest = [], smalls = [];
  for (const m of monsters) {
    for (const e of (m.quests && m.quests.entries) || []) {
      const x = ENTRY[e.rank], stars = parseInt(String(e.level).replace(/\D/g, ""), 10);
      if (!x || !stars) continue;
      const objective = objectives.get(`${x[0]}|${e.quest}`);
      if (objective !== undefined && !target(objective, m.name)) continue;
      note(seen, m.name, x[0] + (x[0] === "L" && stars <= 2 ? "12" : ""), at(x[1], stars + x[2]));
    }
    // A small monster has no quest list of its own in the LookUp, and the
    // quests' monster lists leave most of its appearances out (Bullfango is
    // listed in no Elder quest). In a band where no quest lists it, it is
    // taken to appear from that band's first level.
    const small = isSmall(m);
    let s = seen.get(m.name);
    if (small) {
      smalls.push(m.name);
      s = Object.assign({}, s);
      for (const band of ["E", "N", "L", "H", "G"]) if (!s[band] && !(band === "L" && s.L12)) s[band] = FIRST[band];
      if (!s.L12) s.L12 = s.L;
    }
    if (!s) { noQuest.push(m.name); continue; }
    const tables = [...(m.carve || []), ...(m.break || []), ...(m.capture ? [m.capture] : [])];
    const early = tables.some(t => t.guild_low_12);
    const or = (...keys) => keys.reduce((r, k) => (s[k] ? any(r, s[k]) : r), NOWHERE);
    const when = {
      guild_low_12: or("L12"),
      elder_guild_low: early ? or("E", "L") : or("E", "L", "L12"),
      nekoht_guild_high: or("N", "H"),
      g_rank: or("G"),
    };
    for (const t of tables) for (const col of Object.keys(when)) for (const r of t[col] || []) add(r.item, when[col], `${m.name} ${t.label} ${col}`);
  }

  // Gathering.
  const quiet = [];
  for (const area of json("gathering.json")) {
    const here = areas.get(area.area);
    if (!here) quiet.push(area.area);
    for (const col of Object.keys(GATHER)) {
      let reg = NOWHERE;
      for (const band of GATHER[col]) { const r = here ? here[band] : FIRST[band]; if (r) reg = any(reg, r); }
      for (const zone of area.zones) for (const node of zone.nodes) for (const r of node[col] || []) add(r.item, reg, `${area.area} ${zone.zone} ${col}`);
    }
  }

  // Combinations, to a fixed point.
  const combos = json("combos.json");
  for (let changed = true; changed;) {
    changed = false;
    for (const c of combos) {
      const a = regions.get(itemName(c.mat1)), b = regions.get(itemName(c.mat2));
      if (a && b && add(c.result, all(a, b), `combine ${c.mat1} + ${c.mat2}`)) changed = true;
    }
  }

  // names: the materials; setRank 0 / 1 / 2 / null. Returns { a, unknown }.
  function ofMaterials(names, setRank) {
    let a = ANYWHERE;
    const unknown = [];
    for (const raw of names) {
      const n = itemName(raw);
      let r = regions.get(n);
      if (!r) { unknown.push(n); r = setRank == null ? NOWHERE : SET_RANK[setRank]; }
      a = all(a, r);
    }
    return { a, unknown };
  }
  return { regions, why, ofMaterials, noQuest, smalls, quiet };
}
