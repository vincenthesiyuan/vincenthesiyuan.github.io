# Viho workspace on Netlify

This directory builds the existing workspace for the reserved Netlify origin. GitHub Pages still uses the legacy ChatGPT Sites sign-in flow, which can be blocked by Cloudflare on other devices. The Netlify build uses Google OpenID Connect and a host-only session cookie, then calls the workspace API on the same origin.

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

The private Sites backend and API relay have been deployed with support for the Netlify origin, and the existing data owner is configured. The private backend still needs the same `WORKSPACE_RELAY_KEY` and the pinned `GOOGLE_OWNER_SUB` as Netlify. Both key values must be present and distinct on Netlify before Google sign-in can begin. Complete runtime configuration and verify the existing records before switching the GitHub Pages entry point.

## Verification

Run `npm ci`, `npm test`, and `npm run build` from this directory. The checked-in `netlify.toml` configures publication of `public/` and deployment of `netlify/functions/` together. On the reserved domain, `/auth/session` returns 503 until configuration is complete and 401 for a new, unauthenticated browser after configuration. Verify the bound owner can read existing records, an unauthorized Google account receives an access denial, logout clears the browser session, and a device previously blocked by `chatgpt.site` can reach the new workspace.
