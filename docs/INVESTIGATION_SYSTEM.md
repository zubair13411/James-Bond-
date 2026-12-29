# Investigation System — The Glass Meridian

## Player-facing loop

1. Accept the active chapter from Mission Inbox.
2. Open the Investigation Desk from the magnifying-glass control in the gameplay HUD.
3. Walk up to the marked desks in the two authored Whitehall offices, the Café Ciel tables, the Edinburgh bookshop shelf or the Market Street Hotel reception and use the normal interact key. The in-world prompt opens the matching clue in the Investigation Desk. Inspection reveals its detailed record, category, location and environmental context.
4. Collect evidence. Collection adds a dated discovery entry to the Field Journal and advances any matching active mission objective.
5. Open the Relationship Board, select two collected records and write the deduction connecting them. Connections are stored as player theories, not automatically treated as proven facts.
6. Open Analysis Puzzles. Each puzzle remains gated until its chapter is active and all prerequisite evidence has been collected.
7. Submit the deduction. Incorrect answers do not advance the mission; a correct answer records the solved puzzle, adds a journal event and completes its mission objective.

## Included case content

- Seven original evidence records across Whitehall, Westminster and Edinburgh, attached to existing procedural interior props for proximity-based interaction.
- Evidence categories: documents, objects and testimony, with environmental context on every record.
- A chronological document reconstruction puzzle supported by document and environmental traces.
- A contradiction-identification puzzle comparing a witness note with a hotel guest ledger.
- An environmental evidence category with a physical cabinet dust-trace clue.
- A relationship board with deduplication and a free-text reasoning note.
- Campaign objectives for evidence collection and puzzle completion.
- Local save/load persistence for inspection state, collected evidence, board links and solved puzzles.

## Verification

The investigation domain module has unit coverage for:
- Inspection and collection state.
- Duplicate-safe evidence connections.
- Puzzle answer validation and evidence prerequisites.
- Unknown IDs being rejected without state mutation.

Run `npm run lint`, `npm test` and `npm run build`. The suite includes a complete six-chapter campaign progression test that collects all required records and solves both deductions.

## Scope boundary

The Investigation Desk is a working in-game UI system and its narrative environmental details are authored as evidence records. It does not yet place bespoke, mission-specific physical clue meshes into the 3D world or provide camera-raycast inspection of individual interior props. Those require a separate engine interaction pass and should not be described as completed by this feature.
