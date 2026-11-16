# Kiro CLI deck checks

One section per CLI step deck check from
`.kiro/specs/phantomdeck-cli/tasks.md`. Each section records the owner's
results on the Stream Deck MK.2 (classic 15 keys).

## CLI step 1: drawer layout, BACK and New Session

- Date: 2026-11-16
- Kiro IDE: 1.4.178
- kiro-cli: 3.3.0
- iTerm2: 3.7.7
- Plugin commit: `9d6e14f`
- Device: Stream Deck MK.2, classic 15 keys
- Before the check: the full `npm test` passed (132 files, 1259 tests).

Owner results:

1. PASS. The home Kiro CLI opener opens the drawer: BACK at (0,0),
   New Session at (0,1), Voice, Model, Compact and Tangent placeholders,
   and nine dark empty slots.
2. PASS. The Model, Compact and Tangent placeholder labels are visible.
3. PASS. New Session opens the folder chooser. Cancel does nothing.
   A chosen folder opens a new iTerm2 window running `kiro-cli` in that
   folder, and the drawer stays open. The next press starts the chooser
   at the last folder.
4. PASS. A second New Session press while the chooser is open does
   nothing.
5. PASS. BACK returns home.
6. PASS. Home, the working screen and the other drawers are unchanged.
