# Personal workspace v2 API

This document records the U0 audit, U1 API contract, and release checks for the existing private tracker. All examples use synthetic records.

## U0 and U1 implementation status

The private Sites application owns the D1 database. The live legacy tables are `completions` and `journal_entries`, keyed by user and task ID or by user, journal kind, and period. The separate public API relay has no database. The relay forwards the signed session to the private application, and the Netlify gateway converts the configured Google owner identity to a short-lived signed assertion. The private application maps that assertion to its configured data owner.

U1 adds an owner check for direct Sites identity and legacy bearer sessions, while preserving the Google assertion path. It also checks the request origin for direct browser writes. Both relays preserve the request and response body, including conflict status. The maximum JSON request size is 180,000 UTF-8 bytes.

The private backend and relay source changes are prepared and tested in their separate source checkouts. Production still runs the previous versions. The private backend's Google owner and relay assertion key need configuration. The Netlify project has the workspace origin configured, and its Google OAuth and session settings are pending. The current audit could read the live D1 schema and records through Sites. Direct HTTP checks encountered Cloudflare access protection, so the authenticated production API remains unverified.

## Read contract

Send `GET /tracker` through the existing bearer-session relay or `GET /api/tracker` through the Netlify gateway.

The response still supplies `profile`, `phases`, `tasks`, and `logs`. When U1 storage is available, the response also contains the following fields.

```json
{
  "workspace": {
    "schemaVersion": 1,
    "revision": 0,
    "plans": [],
    "strategies": [],
    "entries": [],
    "links": []
  },
  "capabilities": {
    "schemaVersion": 1,
    "optimisticConcurrency": true,
    "seedImport": true
  }
}
```

If `workspace` is absent, the private workspace feature is unavailable. An empty `plans` array with `schemaVersion: 1` represents a provisioned workspace without an annual plan. Responses use `Cache-Control: no-store`.

## Write contract

Send JSON to the existing tracker endpoint. Legacy `toggle`, `save`, and `delete` operations retain their response shapes. New operations take an `action` string and an `expectedRevision`. Newly created records start at revision 1. Use `expectedRevision: 0` to create a record. Each plan, action, strategy, and entry includes its `revision`, `createdAt`, and `updatedAt`.

| Action | Additional request fields | Revision checked | Returned record |
| --- | --- | --- | --- |
| `workspace.importSeed` | `mode` (`preview` or `commit`), `seed` | Workspace | `{plan, strategy}` |
| `workspace.savePlan` | `plan` | Plan | Plan including its ordered actions |
| `workspace.saveAction` | `planId`, `record`, `position`, `expectedPlanRevision`, `confirmWithoutEvidence` (optional boolean) | Action and plan | Action |
| `workspace.saveStrategy` | `planId`, `strategy` | Strategy | Strategy with `planId` |
| `workspace.saveEntry` | `record` | Entry | Entry |
| `workspace.archiveEntry` | `id` | Entry | Entry |
| `workspace.saveLinks` | `source`, `targets` | Workspace | Links for that source |

The response contains `{record, revision}`, where `revision` is the resulting workspace revision. A seed preview returns the current workspace revision without writing data. A repeated identical seed commit returns the existing plan and strategy. A conflicting seed for the same year returns 409. The client must preview and display the seed before the owner confirms the commit.

Plan writes include `id`, `year`, `title`, `objective`, nullable `startDate` and `endDate` in `YYYY-MM-DD` format, and `archived`. Actions use the fields in [the annual seed schema](../schemas/annual-plan.seed.schema.json). `position` is the zero-based index in the resulting action array. An action entering `completed` needs an existing journal, asset, or insight link, or an explicit `confirmWithoutEvidence: true`.

Strategy writes include `northStar` and the ordered `layers` array from the seed schema. Each node includes `archived`, which defaults to false on import. Archive a referenced node or remove its references before deleting it. The action's `strategyNodeIds` field stores its links to strategy nodes.

Entry writes include `id`, `kind`, `title`, `contentMd`, `tags`, `status` (`draft`, `active`, or `archived`), nullable `date`, and `metadata`. The validated metadata fields are listed below.

| Kind | Metadata fields |
| --- | --- |
| `blog` | Empty object |
| `asset` | `type` (`project`, `skill`, `benchmark`, `dataset`, `tool`, or `other`), `repository`, `license`, `visibility` (`private` or `public`), `maturity`, `metrics`, `evidence`, `nextMilestone` |
| `insight` | `sources` (HTTP or HTTPS URL array), `claim`, `evidence`, `interpretation`, `uncertainty`, `implications`, `followUp` |
| `opportunity` | `segment`, `problem`, `hypothesis`, `evidence`, `successCriteria`, `experiment`, `experimentStatus` (`planned`, `running`, `validated`, or `rejected`) |

All entry metadata text fields accept empty strings within their length limits. Workspace entries stay private, including assets whose repository visibility is `public`.

Link references use `{type, id}`. Supported types are `plan`, `action`, `strategyNode`, `blog`, `asset`, `insight`, `opportunity`, `task`, and `journal`. A legacy task uses its existing ID. A journal uses `daily:YYYY-MM-DD` or `monthly:YYYY-MM`. Saving links replaces the named source's target list. Every new reference must resolve within the authenticated owner's workspace.

| Status | Meaning |
| --- | --- |
| 400 | Invalid fields, date, duplicate ID, or reference |
| 401 | Missing or invalid owner session |
| 403 | Disallowed request origin |
| 404 | Record unavailable to this owner |
| 409 | Stale revision or conflicting year/seed. Fetch the workspace again before retrying. |
| 413 | Request or workspace storage limit exceeded |
| 500 | Storage operation failed |

Conflict responses include `error` and `currentRevision`. The server compares the full workspace storage revision atomically as well as the relevant record revision. Always reload the current workspace on conflict and preserve the local edit for reconciliation.

## Persistence and rollback

U1 uses an additive `workspace_documents` table in the private D1 database. One row stores the versioned workspace document for one owner. A conditional write checks the document revision, so concurrent requests cannot overwrite each other's changes. Seed import writes the plan, actions, strategy and import digest together. The digest permits retries even after later edits to the imported plan. The document has a 1,500,000-byte size limit. A future migration can split the document into tables when the workspace requires a larger capacity.

Complete these checks before releasing the backend.

1. Export the existing records from the authenticated workspace into private storage. Verify the export against the existing D1 tables and keep the previous deployed backend and relay versions available.
2. Confirm that the configured private data owner matches the existing records. Configure the Google owner and distinct relay assertion key on the private backend and gateway if Google sign-in is enabled.
3. Apply the additive backend migration through the Sites deployment workflow. Verify the new table and the existing table contents through the private Sites database tools. Roll out the backward-compatible relay update.
4. Check the legacy GET and POST operations and the new optional workspace response through each configured login path. Check the rejection of unauthenticated and non-owner requests. Use synthetic content in an isolated test workspace for write checks.
5. If the release fails, restore the previous backend and relay versions. Keep the additive table intact. The previous backend uses the existing tables independently. Verify legacy reads again and retain any owner export privately.
6. Deploy the U2 editor only after the backend reports workspace capability. Import the real annual seed from the signed-in workspace after reviewing the preview.

No production migration or owner seed import has been performed during local U1 implementation.

## U2 editor integration

The `#development` view renders the annual plan and strategic hierarchy from the optional authenticated workspace response. It reads the workspace again after a mutation and reports a save only after the returned revision is available. A conflict preserves the in-memory draft, offers a view of the latest cloud record, and requires an explicit revision reconciliation before retrying.

The editor uses `strategyNodeIds` for action-to-node associations and `workspace.saveLinks` for evidence. Journals open in their existing editor. Asset, blog, and insight records can be selected and viewed when available. Their authoring modules are scheduled for U4 and U5. Restoring an archived action sets its status to `planned`, which the owner can edit.

The production U2 acceptance checks require the deployed U1 backend and working owner authentication. Local browser tests use the built private U1 tracker and an isolated synthetic D1 database, including two independent browser sessions.
