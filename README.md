# Viho | Personal Development

A static, responsive personal workspace served directly by GitHub Pages. The complete user interface lives in this repository; no iframe or external dashboard redirect is used.

## Structure

- `index.html`: app document, restrictive content security policy
- `assets/app.js`: dashboard, roadmap checklist, daily journal, monthly review, archive, export and session handling
- `assets/style.css`: responsive visual system
- `assets/favicon.svg`: site identity
- `.nojekyll`: serve static assets directly
- `workspace/index.html`: legacy entry redirects to the homepage on the same origin

## Architecture

The frontend authenticates through an owner-only identity service. A successful sign-in returns a time-limited signed session in the URL fragment, validated against a random login state and removed from the URL. The frontend then calls a dedicated HTTPS API relay restricted to this GitHub Pages origin. The backend independently validates the signed session, then reads and writes the owner's existing cloud data. Authentication credentials are server-managed secrets, never stored in the public repository.

No personal roadmap content, progress, or journal entries are committed to GitHub. The public shell contains only a login screen. Authenticated content is loaded on demand; the signed session is stored in sessionStorage and removed on logout. The backend is currently owner-only. In a future public release, separate selected published content from private records and retain exclusive edit permissions.

## Industry radar

Open **行业雷达** in the signed-in workspace. **每日动态** groups GitHub releases, selected project commits, and X post links by Asia/Shanghai date. **来源目录** lists the monitored sources and their official links. **跟踪索引** lets you save an entity from either view or add one manually, record notes and an original link, and pause tracking. The **只看跟踪中** filter includes new updates from tracked entities in the source catalog.

- Index entries and notes are stored in IndexedDB in the current browser profile. Export and import JSON to back up or transfer them. Import merges by record ID and keeps the newer record.
- Edit [the source catalog](radar/sources.json) to add a public GitHub repository or X handle to daily collection. GitHub sources use releases by default. Use `"mode":"commits"` for projects with no release feed. A manually added index record can match a catalog entry by entity name and type or X handle.
- [Industry radar](.github/workflows/industry-radar.yml) runs at 08:17 Asia/Shanghai and on source changes to `master`. It can also be run manually from GitHub Actions. It publishes the public feed to the `radar-data` branch and leaves the Pages deployment source as configured. GitHub activity is retained in the feed for 90 days. The source directory stays available if the snapshot cannot be loaded.
- For research posts, add the repository Actions secret `X_BEARER_TOKEN` from an X API app with Recent Search access and available usage credits. Collection requests up to 30 original posts from listed accounts per run, covering the API's recent-search window. Only links and identifying metadata are published, and links are retained in the live feed for seven days. The UI shows when X is unconfigured or a source failed.
- Run the collector locally with `python scripts/update_radar.py --output radar-feed.json`. Pass `--previous` followed by a previous snapshot to merge recent results. The output is public source metadata. Keep personal index backups out of the repository.

## Development

No package manager or build step required. The UI uses standards-based ES modules, HTML, and CSS. GitHub Pages serves the repository root. Session/API calls are restricted to the deployed HTTPS origin; do not weaken production authorization to develop locally.
 
`node --check assets/app.js` verifies the JS parses.

The private backend and relay are independently deployed server applications; this public repository intentionally does not contain their private configuration or credentials.
