# Run and deploy Trace

## Local without Docker

Install Node.js 22.14 or later. From the repository root run:

```sh
npm ci --prefix frontend
npm run build
npm start
```

Open [Trace](http://localhost:8000/) and [the API reference](http://localhost:8000/api/docs). Node reads a root `.env` when present. The API initialises the SQLite schema on startup. Local data persists in the database file configured by `TRACE_DB`. Keep that file and its WAL files on a writable local filesystem.

To install test tooling, run `npm ci` at the root. Browser tests discover Microsoft Edge on Windows. You can set `TRACE_BROWSER_EXECUTABLE` or install Playwright's Chromium with `npm exec -- playwright-core install chromium`.

For a private workspace, generate a digest from standard input and set `TRACE_ACCOUNTS` to a JSON array. Example fields are shown with a placeholder digest:

```json
[{ "username": "operations-admin", "role": "administrator", "passwordHash": "<generated digest>" }]
```

On PowerShell 7, use `(Read-Host -Prompt 'Trace account password' -MaskInput) | node backend/hash-password.mjs`. Store only the resulting digest in the private environment file or credential manager. The accepted roles are `administrator`, `investigator` and `viewer`.

## Local with Docker

```sh
docker compose up --build
```

Compose maps port 8000 to loopback and stores SQLite in a named volume. Demo access is enabled for the local Compose service. Docker and Compose configuration are provided for environments with those tools installed.

## Render compatibility

Create a Docker Web Service from this repository only after deployment has been authorised. The root Dockerfile builds the static Next application and serves it from the API on the port supplied by Render. Use `/health` as the health path. Render requires the web process to bind to `0.0.0.0`. [Render Web Services](https://render.com/docs/web-services), [Docker on Render](https://render.com/docs/docker).

Use an attached persistent disk on an eligible paid plan, mount it at a location writable by the container user and set `TRACE_DB` to the database path under that mount. Start with a fresh synthetic-only environment when evaluating ephemeral hosting. Changes on the default ephemeral filesystem can disappear after restarts or redeploys. [Render persistent disks](https://render.com/docs/disks).

Set `TRACE_SECURE_COOKIE=true` and set `TRACE_ORIGIN` to the site's external HTTPS origin. Demo access in the image defaults to disabled. Enable it intentionally for a standalone synthetic deployment, or provide hashed accounts through the platform's secret configuration. Deploy a single application instance against a local SQLite volume. A separate managed PostgreSQL deployment needs the persistence adapter and migrations described in the roadmap.

## Local inference and public demonstration

Local inference uses a separate loopback server on the same Windows host, as shown in [local setup](LOCAL_AI_SETUP.md). A remote deployment's loopback belongs to the remote instance. For a synthetic public demonstration use a fresh database and set `TRACE_DEMO=true`, `TRACE_PUBLIC_DEMO=true` and `AI_ENABLED=false`. Trace disables private sign-in, uploaded sources and live inference in this mode and can display recorded synthetic examples from a completed local evaluation.

For future self-hosted inference, run a managed local sidecar or design a separate private service with audited authentication and data scope. The MVP does not expose a tunnel or browser-to-model connection.

No hosted application is advertised. The reproducible release demo runs locally with the fixture data and can be shown with the screenshots in the README. For a short recording, show the overview, open a discrepancy, follow a source citation, generate a labelled summary, record feedback, then open the evaluation page to distinguish saved measurements from the live interaction.
