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

## Development

No package manager or build step required. The UI uses standards-based ES modules, HTML, and CSS. GitHub Pages serves the repository root. Session/API calls are restricted to the deployed HTTPS origin; do not weaken production authorization to develop locally.
 
`node --check assets/app.js` verifies the JS parses.

The private backend and relay are independently deployed server applications; this public repository intentionally does not contain their private configuration or credentials.
