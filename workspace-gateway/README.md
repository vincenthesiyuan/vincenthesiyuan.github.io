# Viho workspace on Netlify

This directory builds the existing workspace for the reserved Netlify origin. GitHub Pages still uses its current sign-in flow. The Netlify build uses Google OpenID Connect and a host-only session cookie, then calls the workspace API on the same origin.

## Runtime configuration

Use a Google Web application OAuth client with the exact callback `https://viho-workspace.netlify.app/auth/google/callback`. Configure the following in the Netlify production Functions environment.

| Variable | Value |
| --- | --- |
| `WORKSPACE_ORIGIN` | `https://viho-workspace.netlify.app` |
| `GOOGLE_CLIENT_ID` | Web application OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | OAuth secret, marked as secret |
| `GOOGLE_OWNER_SUB` | Verified immutable Google subject of the workspace owner |
| `WORKSPACE_SESSION_KEY` | Random 32-byte base64url key, marked as secret |
| `WORKSPACE_RELAY_KEY` | Separate random 32-byte base64url key, marked as secret |

The existing private Sites backend needs the same `WORKSPACE_RELAY_KEY`, the pinned `GOOGLE_OWNER_SUB`, and `WORKSPACE_DATA_OWNER` set to the legacy owner ID verified through the existing owner sign-in. The existing relay must allow the Netlify origin. Keep the two Sites' existing visibility settings and deploy the relay and private verifier updates before switching the GitHub Pages entry point.

## Verification

Run `npm ci`, `npm test`, and `npm run build` from this directory. Publish `public/` and deploy the functions in `netlify/functions/` together. On the reserved domain, verify the bound owner can read existing records, an unauthorized Google account receives an access denial, logout clears the browser session, and a device previously blocked by `chatgpt.site` can reach the new workspace.
