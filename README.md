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

Open **行业雷达** in the signed-in workspace. **每日动态** groups X posts, official RSS headlines, and GitHub activity by Asia/Shanghai date. Filter by source, company, researcher, organization, or news outlet. **来源目录** lists the monitored accounts and feeds. **跟踪索引** lets you save an entity, record private notes, and pause tracking. **只看跟踪中** filters the feed to active tracked entries that match the source catalog.

- Index entries and notes are stored in IndexedDB in the current browser profile. Export and import JSON to back up or transfer them. Import merges by record ID and keeps the newer record.
- Edit [the source catalog](radar/sources.json) to add a public X handle, HTTPS RSS or Atom feed, or GitHub repository to daily collection. GitHub sources use releases by default. Use `"mode":"commits"` for projects with no release feed. A personal index entry matches the catalog by ID, name and type, or X handle. The public collector reads the source catalog. Personal entries and notes stay in the browser.
- [Industry radar](.github/workflows/industry-radar.yml) runs at 08:17 Asia/Shanghai and on source changes to `master`. It can also be run manually from GitHub Actions. It publishes the public feed to the `radar-data` branch and leaves the Pages deployment source as configured. GitHub activity is retained in the feed for 90 days. The source directory stays available if the snapshot cannot be loaded.
- To collect X posts, add the repository Actions secret `X_BEARER_TOKEN` from an X API app with Recent Search access and available usage credits. The collector checks for activity since the last successful run with a one-hour overlap. It requests up to 30 original posts per run and searches the last two days for new sources. The public snapshot keeps post links and identifying metadata for seven days. GitHub and RSS continue independently. The feed shows when X is unconfigured, a source fails, or the snapshot is stale.
- Run the collector locally with `python scripts/update_radar.py --output radar-feed.json`. Pass `--previous` followed by a previous snapshot to merge recent results. The output is public source metadata. Keep personal index backups out of the repository.
- To refresh the live feed from an authenticated Git checkout, run `python scripts/publish_radar.py`. The publisher reads the previous snapshot, creates a new commit on `radar-data`, and leaves the checkout files alone. The workflow uses the same command.

## Development

No package manager or build step required. The UI uses standards-based ES modules, HTML, and CSS. GitHub Pages serves the repository root. Session/API calls are restricted to the deployed HTTPS origin; do not weaken production authorization to develop locally.
 
`node --check assets/app.js` verifies the JS parses.

The private backend and relay are independently deployed server applications; this public repository intentionally does not contain their private configuration or credentials.

See the [personal workspace v2 API contract and release checks](docs/PERSONAL_WORKSPACE_V2_API.md) for the U0 audit and U1 backend integration. Review a private seed in the authenticated workspace before importing it. Deploy the backend migration before enabling the new editor.

The annual plan and strategy editor uses `#development`. It becomes available after the signed-in tracker returns the versioned workspace response. The year selector, action and strategy forms, and private seed preview use the authenticated API. Drafts stay in memory until saved or discarded.

Run `node --test tests/workspace-model.test.mjs tests/workspace-editor.test.mjs` for model and editor rendering checks. Run `npm test` from `workspace-gateway` to verify the hosted build and authentication gateway. The optional `tests/workspace-browser.test.mjs` test uses an isolated local D1 database and two browser sessions. It requires a built U1 backend, a local `playwright-core` installation, a Chromium executable, and a short writable D1 test directory. Set `WORKSPACE_TEST_BACKEND`, `WORKSPACE_TEST_PLAYWRIGHT`, `WORKSPACE_TEST_BROWSER`, and `WORKSPACE_TEST_D1_DIR` to those locations, run `node workspace-gateway/build.mjs`, and then run `node --test tests/workspace-browser.test.mjs`.
