# MHFU Equipment Set Finder

Pick the armor skills you want; the app searches every combination of Monster Hunter Freedom Unite armor and
decorations for sets that activate them.

Game data was extracted from the PSP ROM for the US version. AthenaADP's Armor Set Search's code was used as a
research reference.

Every set is totalled a second time by separate code (`docs/engine.js`, through `docs/guard.js`) before it is shown.
A set that fails that check is dropped, counted in the status line and logged to the console.

## Run

    node scripts/dev-server.mjs 8141

Plain JavaScript, no build step, served from `docs/`.

## Data

    python scripts/read_ladder.py     # points -> skill table from BOOT.BIN (needs mh-rom-tools; MHROM_FU_BOOT)
    node scripts/build-data.mjs       # docs/data/*.js from mh-rom-tools' out/fu and the MHFU LookUp

The build fails if a piece's skills or slots disagree between the ROM bundle and the LookUp. `build-report.txt`
lists the pieces the LookUp does not have.

## Tests

    node scripts/test-engine.mjs        # the checker
    node scripts/test-search.mjs        # solver vs brute force on small tables, then real requests
    node scripts/test-lookup-sets.mjs   # the LookUp's full-set skills vs the checker

## Known limits

- Quest-level limits (Village 1-9 stars, Guild Low 1 star to G3) are worked out per piece from the LookUp's quest, monster and gathering data by `scripts/ranks.mjs`; they are not read from the ROM. The assumptions are listed at the top of that file and in `docs/data/build-report.txt`.
- 27 pieces have no smithy recipe in the LookUp (11 it lists with no materials, 16 it does not have); the armor data
  marks them `u: 1`. They are searched by default. With the query panel's "Uncraftable armor" option set to No
  (`query.uncraftable === false`) the solver leaves them out and the checker fails a set that holds one; a pinned
  piece is exempt, as it is from the quest-level limit. A saved query without the option counts as Yes.
- 11 pieces have no known quest level and are only searched with Village 9 stars and Guild G3 both chosen.
- The game activates at most six skills, so at most six can be chosen. A set that has the points for a wanted
  skill but more than six skills is shown with the skill that does not activate named, and listed last.
- With negative skills hidden, a set whose negative skill is kept from activating only by six other skills coming
  before it in the game's table is not found.
