r"""read_ladder.py -- reads the game's points -> activated skill table into scripts/ladder.json.

    set MHROM_FU_BOOT=<folder with BOOT.BIN and DATA.BIN>      (US game, ULUS10391)
    python scripts/read_ladder.py [path to mh-rom-tools]

READ FROM THE GAME'S CODE (BOOT.BIN, addresses as loaded):
  0x088D897C  the hunter's skill set-up. It walks the table at 0x089B7C80, 7-byte rows ended by a first byte of
              0xFF. Row: +0 tree id, then the activated skill id for a tree total of
                  +1  <= -20     +2  <= -15     +3  <= -10     +4  >= 10     +5  >= 15     +6  >= 20
              (0x088D8A8C..0x088D8B58: slti -19 / -14 / -9, then slti 20 / 15 / 10). The thresholds are in the
              code, the same for every tree. Skill id 0 = nothing at that step.
  0x088D8DA4  stores one entry per tree that reaches a step and stops at SIX entries (slti 6). Rows are walked in
              table order, so only the first six such trees count. An entry is taken even when the step's skill
              id is 0 (the counter is raised either way).
  0x088D8DF4  a tree's total: the five other equipment records' points, plus 0x0885D1D4 for the chest.
  0x0885D1D4  Torso Inc: the chest record's points for the tree (0x0885CF9C adds the piece's own five pairs and
              its three decorations) times 1 + the number of equipment records that carry tree 1.
Names: f0019 text section 1, 906 + skill id (trees: 806 + tree id).
"""
import hashlib
import json
import os
import sys

TOOLS = sys.argv[1] if len(sys.argv) > 1 else r"C:\Coding Repos\mh-rom-tools"
sys.path.insert(0, os.path.join(TOOLS, "fu"))
import romcfgfu  # noqa: E402,F401  (sets up the import path and the ROM folder)
import romfu as R  # noqa: E402

TABLE = 0x089B7C80
text = R.text(1)


def clean(s):
    # The text reader hands back the two UTF-8 bytes of the multiplication sign in "[x2]" as two characters.
    try:
        s = s.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        pass
    return s.strip()


rows, va = [], TABLE
while R.byte(va) != 0xFF:
    rows.append(list(R.raw(va, 7)))
    va += 7
ids = sorted({i for r in rows for i in r[1:] if i})
out = {
    "source": {
        "boot_sha256": hashlib.sha256(R.BOOT).hexdigest(),
        "table": "0x%08X" % TABLE,
        "rows": "tree, then the skill id at <=-20, <=-15, <=-10, >=10, >=15, >=20",
        "max_active": 6,
    },
    "rows": rows,
    "trees": {str(r[0]): clean(text[806 + r[0]]) for r in rows},
    "names": {str(i): clean(text[906 + i]) for i in ids},
}
path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ladder.json")
with open(path, "w", encoding="utf-8", newline="\n") as f:
    json.dump(out, f, indent=1)
    f.write("\n")
print("rows", len(rows), "skills", len(ids), "->", path)
