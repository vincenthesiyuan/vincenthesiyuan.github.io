# Personal Workspace v2 — integration plan and implementation spec

Status: Proposed · 2026-12-21
Scope: owner-only personal development and research workspace. This public document contains generic contracts only; actual plan content must be provisioned in the authenticated private datastore.

## 1. Baseline and design decisions

Verified against master 66ee16a67bbad1182e4829b2ac2b460f29069b14:
- `index.html`, `assets/app.js`, `assets/style.css`: static ES-module shell, owner-auth gate, responsive navigation.
- `app.js`: GET tracker returns `{profile, phases, tasks, logs}`; POST actions `toggle`, `save`, `delete`; journal is keyed by kind and period; task links and draft recovery already exist.
- `assets/radar.js`, `radar-index.js`: public feed and browser-local tracking index. Keep them independent from private insights.
- `workspace-gateway`: Google OIDC, owner-bound application session, same-origin /api/tracker forwarding to the relay; GitHub Pages uses the existing bearer-session variant.
- Repository visibility is public; static JS, JSON, branches, PRs, Actions logs and Pages assets must never contain real private records. The private tracker backend is deployed separately and is not in this repo.

Decision: retain the current vanilla JS/CSS stack, authenticated shell, timezone (Asia/Shanghai), both login paths, existing route/task IDs, journal records and radar. Reframe the site as a general personal workspace. Do not build another standalone site, change visibility, weaken auth, rewrite the whole app, or publish private records.

## 2. Information architecture

| Module | Hash/view | Responsibility | Editing |
| --- | --- | --- | --- |
| Home | #overview | Annual objectives, current week, progress, recent records/assets | Navigation; no duplicated editable content |
| Personal development | #development | Annual plans, action items, strategic map, existing career roadmap (legacy route alias) | Create/update/archive plans/actions, reorder and edit map, status and evidence |
| Journal | #daily / #monthly | Daily events, technical notes, monthly reflection | Preserve existing editor; add links to actions/assets/articles/insights |
| Blog | #blog | Technical notes, articles, draft publishing candidate | Create/edit/search/archive, preview; private by default |
| Technical assets | #assets | Projects, skills, benchmarks, datasets, reusable tools, supporting evidence | Create/edit/link/status; no large binary uploads in MVP |
| Industry intelligence | #radar / #insights | Radar signals as input, private structured analyses as output | Preserve radar; author and link analyses |
| Commercial exploration | #opportunities | Problem, customer segment, hypothesis, experiments and results | Create/edit/archive, evidence and next action |

Keep deep links #roadmap, #daily, #monthly, #radar working. In development, use a tab/subnav for Annual Plan / Strategy Map / Career Roadmap. Desktop sidebar groups development, knowledge and exploration; collapse safely on mobile. Home headline is workspace-wide, while the existing profile headline and career goals remain inside the career roadmap.

```mermaid
flowchart TD
    H[Private workspace home] --> D[Personal development]
    D --> A[Annual action plan]
    D --> S[Strategic map]
    D --> R[Existing career roadmap]
    H --> J[Journal / monthly review]
    H --> B[Technical blog]
    H --> T[Technical assets]
    H --> I[Industry insights]
    H --> C[Commercial exploration]
    F[Industry radar] --> I
    A --> J
    A --> T
    S --> T
    T --> B
    I --> C
    C --> A
```

## 3. Annual plan editor (P0)

One plan per year, not a hard-coded annual page; switch years and archive old plans without deleting logs. A new plan starts empty; initial content is a private seed conforming to `schemas/annual-plan.seed.schema.json`, imported once via authenticated API, never bundled.

- Header: editable title, year and objective, date range; revision and updated time shown.
- Summary: show status counts (planned/in progress/blocked/completed/archived); completion = completed / active, 0 active => no percentage. Progress changes through explicit user actions, not elapsed time.
- Action cards: label, priority, scenario, implementation, first step, due dates, measurable acceptance criteria, status, notes, subtask checklist, links to journals/assets/insights. Filter by status, quarter and priority; drag/reorder plus keyboard up/down; Add/Edit/Archive.
- Detail drawer/form: all action fields editable, including scenario, implementation, first step and KPI. Save/cancel, validate, warn before navigation, explicit unsaved state; archived actions can be restored and their evidence remains addressable. Do not let a new year's seed overwrite an existing year.
- First-step checklist: actionable this-week view is derived from action dates and checklist, not a second data source.
- Evidence: select existing records by immutable IDs; show linked evidence and open its original editor. Completing an action with no evidence requires explicit user confirmation, not silent fabrication.

## 4. Strategic map editor (P0)

A structured hierarchy (one north-star statement, ordered layers, ordered nodes) rendered as an accessible layered diagram; stable node IDs enable action and asset links. Render from persisted data instead of embedding an image. Each node includes title, optional description, and linked action/asset IDs. Editor supports add, rename, edit description, move layer, reorder layer/node, archive or delete unused node; warn on referenced node removal. Mobile renders a stack of cards. Preserve descriptive titles, content and order across reload. Draft edits can be reviewed before saving. No arbitrary graph editor required in MVP.

Use this default hierarchy shape, with actual owner-provided text supplied privately:
1. Infrastructure (tools, workflow, knowledge, evaluation)
2. Capabilities (skills and domain competencies)
3. Technical assets (reusable systems, projects and artifacts)
4. Value (career, external impact, business exploration)
5. North star (long-term strategic objective)

```mermaid
flowchart BT
    Base[Infrastructure] --> Skills[Professional capabilities]
    Skills --> Assets[Compounding technical assets]
    Assets --> Value[Value and impact]
    Value --> Goal[North star]
```

Actions can link to multiple strategic nodes. Node detail shows associated actions and evidence; do not infer completion from node count.

## 5. Private content and API design

Seed format: `schemaVersion=1`, `plan` with year/title/objective/actions, `strategy` with northStar/layers. Use stable client-generated IDs for seed references, never use display labels as keys. Backend validates JSON schema plus unique IDs, referenced IDs, date validity, sensible lengths, allowed status values and ownership. Server adds owner ID (from authenticated identity), timestamps and revision. Reject unexpected fields. Store existing data unchanged.

Proposed persistence (private backend only; names illustrative, map to actual backend after source audit):
- `annual_plans(owner_id, id, year, title, objective, revision, created_at, updated_at)` unique owner/year
- `annual_actions(owner_id, plan_id, id, order_index, priority, status, title, scenario, implementation, first_step, due_date, acceptance, notes, ...)`
- `action_steps(owner_id, action_id, id, title, done, due_date, order_index)`
- `strategy_maps(owner_id, plan_id, revision, north_star)`, `strategy_layers`, `strategy_nodes`
- `private_entries(owner_id, id, kind, title, content_md, tags, status, dates, revision, metadata)` for blog/assets/insights/opportunities; specialized validated metadata, not an unrestricted blob.
- `entry_links(owner_id, source_type, source_id, target_type, target_id)` for relations. Enforce owner at every lookup. Where journal has no immutable ID, use a canonical kind/period key until migration; preserve existing taskIds.

API extends existing tracker instead of adding another authentication mechanism. Deploy private backend first:
- Existing GET remains backward compatible; optional `workspace: {schemaVersion, plans, strategies, entries, links}` and `capabilities`. A missing field means feature unavailable, not empty data.
- Existing POST actions retain exact semantics. Introduce namespaced operations `workspace.importSeed`, `workspace.savePlan`, `workspace.saveAction`, `workspace.saveStrategy`, `workspace.saveEntry`, `workspace.archiveEntry`, `workspace.saveLinks`. Each validates payload, owner and revision. Use record IDs and expectedRevision; apply mutations atomically and return canonical record + new revision. If conflicting edit, 409 with current revision; user may reload or reconcile, never silently overwrite. Seed import is transactional, previewed, idempotent (same seed/owner/year) and rejects conflicting pre-existing content. Set explicit request/record limits (gateway currently caps POST at 180000 bytes; avoid large single payloads).
- API response: `Cache-Control: no-store`, no content in telemetry, no private query strings. UI displays explicit loading/error/empty states, not fabricated defaults.
- Existing GitHub Pages bearer auth and Google OIDC gateway (owner-bound cookie) must continue to enforce server-side authorization; CORS is not authentication. Cross-origin relay should reject non-allowlisted origin; reject unauthenticated and non-owner requests. Keep auth secrets in server config.
- Do not place private seed or exports in repo, static bundle, PR/issue bodies, public artifacts, radar-data, or browser durable plaintext storage. Owner signs in before content read. Logout clears in-memory private state. Session expiry can retain a scoped, short-lived draft via existing recovery mechanism only; review risk and clear on explicit logout. No private data written through service worker/cache. Import button requires owner auth and sends to existing private API; no automatic upload from public repository.
- Future public site: explicit reviewed publication to separate read-only public model; not a visibility toggle over private records.

## 6. Data flows and interaction

```mermaid
sequenceDiagram
    actor Owner
    participant UI as Authenticated workspace
    participant Relay as Existing gateway / relay
    participant DB as Private owner store
    Owner->>UI: Sign in
    UI->>Relay: GET tracker (authenticated)
    Relay->>DB: owner-scoped read
    DB-->>UI: profile, phases, tasks, logs + workspace
    Owner->>UI: Edit action or strategy
    UI->>Relay: POST namespaced action + expectedRevision
    Relay->>DB: validate and atomic update
    DB-->>UI: canonical record + revision
    UI-->>Owner: Saved state / conflict or actionable error
```

Blog editor: title, markdown, tags, status, date, linked action/asset; safely escaped markdown/plaintext preview (never raw HTML execution), private draft until explicit separate publishing flow. Assets: type, status, repository reference, license/visibility, maturity, key metrics, evidence, next milestone. Insights: source links, claim, evidence, interpretation, uncertainty, implications, follow-up; no recommendation inferred automatically. Commercial opportunities: segment, problem, hypothesis, evidence, success criteria, experiment/status; record validation, not just ideas. Use one shared entry-list/detail component with per-kind field schema; no false data or prefilled metrics.

## 7. Proposed repo change set (implementation, not included in this planning PR)

```
assets/
  app.js                  # navigation + load/mutate/auth integration
  workspace/
    model.js              # validation, selectors, normalization
    development.js        # annual cards + strategy UI
    entries.js            # blog/assets/insights/opportunities list/editor
    links.js              # shared evidence picker
    workspace.css         # shared style extensions
schemas/
  annual-plan.seed.schema.json
tests/
  workspace-model.test.mjs
  workspace-editor.test.mjs
docs/
  PERSONAL_WORKSPACE_V2_PLAN.md
workspace-gateway/
  test/                   # relay authorization and new action/body regression
```

Keep private backend migrations/tests in its own source workspace. README should document deployment order and private import, not contain seed data. Add independent repository CI for JS parse/unit tests if useful, never using real private seed or OAuth secrets. Export includes versioned plan/strategy/entry data, existing tasks/logs and links; explicit user download; no public file creation.

## 8. Implementation units and acceptance gates

| Unit | Scope | Gate |
| --- | --- | --- |
| U0 | Audit private backend/source and runtime, confirm existing auth/ownership and backup/rollback plan | Authorized read/check of current schema and existing data; no data mutation |
| U1 | Versioned model, private migration, idempotent owner import and API contract | Existing GET/POST unchanged; auth/CSRF and IDOR tests; invalid seed atomic rejection; repeated import no duplicates |
| U2 | Annual plan and strategy editor | All action fields, status/checklist, node/layer edits, ordering persist across reload and another authenticated device; explicit 409 handling; no private text in public Git diff/network before login |
| U3 | General workspace overview/nav and career roadmap preservation | Deep links, legacy tasks and journal data intact; responsive check; no lost draft |
| U4 | Journal links, asset catalog and blog | Cross-links, archive and export round-trip; safe rendering; correct existing task counts |
| U5 | Insight/opportunity modules, radar references | Structured record CRUD; existing public radar remains functional; records private |
| U6 | Verification and release | Test both auth modes (if configured); logged-out bundle/GET/POST negative tests; cross-device persistence; browser smoke test desktop/mobile; import real private seed only after backend confirmed |

Priority is U0–U3 then U4–U6. U0 is the dependency: public repo alone cannot implement dependable cloud persistence. Do not claim completion if private API has not been upgraded. Roll out additive migration and backend first, frontend after feature availability, then owner import. Do not switch hosting or auth during this change. Keep migration reversible or backup/export and rollback compatibility verified. No auto-merge or deploy in planning PR.

See the [U0 audit and U1 API contract](PERSONAL_WORKSPACE_V2_API.md) for the implementation status and release checks.

## 9. Definition of Done (editable content)

- Owner sees all imported annual actions and strategic hierarchy in existing signed-in workspace.
- Owner can modify every action and strategy field, add/archive/reorder, mark checklist items, and see updated status/progress.
- Saved edits survive page refresh and sign-in from another device; no misleading local-only success.
- Private seed data is never present in public repo, Pages bundle, public feed or build logs.
- Original career roadmap, journal history, industry radar and auth still work.
- Daily/monthly reviews can link action evidence and monthly summary reflects actual completion.
- Additional blog, asset, industry and commercial modules support private authoring; future public publication requires separate explicit approval.
