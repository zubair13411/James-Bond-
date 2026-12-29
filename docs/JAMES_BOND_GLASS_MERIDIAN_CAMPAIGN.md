# The Glass Meridian — Original Story Campaign

## Campaign structure

The first original campaign arc contains six sequential chapters. The story is a character-led investigation spanning the existing Whitehall, London and Edinburgh Old Town world chunks.

1. **The Whitehall Courier** — report to Whitehall, inspect an accessible interior, and speak with Clara Mercer.
2. **The Northern Signal** — travel to Edinburgh Old Town and meet Callum Fraser.
3. **The Glass Archive** — return to Whitehall, inspect an interior, and speak with David Hale.
4. **A Name in the Ledger** — speak with Nadia Okafor in Whitehall.
5. **The Quiet Registration** — return to Edinburgh, inspect an accessible interior, and speak with Fiona Grant.
6. **The Glass Meridian** — return to Whitehall and present the complete account to Clara Mercer.

## Runtime progression

- Only one mission can be active at a time.
- A chapter is available when its prerequisite chapter is completed.
- Objective progress is driven by real game events: active sector arrival, building entry, and a conversation with the named NPC profile.
- A mission automatically completes when all its objectives are complete.
- The final chapter presents two mutually exclusive narrative decisions.
- Mission objective completion and the finale decision are included in local/cloud save payloads. Older saves are migrated by matching objective IDs, retaining the new trigger metadata from the campaign catalogue.

## Cinematic presentation

Each chapter has an original cinematic opening description, mission briefing, and debrief. The Mission Inbox provides a full-screen opening-sequence presentation and displays the finale's chosen outcome.

This is a text-led cinematic briefing system. It does not claim to contain pre-rendered film footage, recorded voice acting, or bespoke in-engine cutscene camera animation.

## Verification

Run:

- `npm run lint`
- `npm test`
- `npm run build`

The GitHub Actions workflow `.github/workflows/campaign-verification.yml` runs all three checks on pushes to the campaign branch and pull requests to main.
