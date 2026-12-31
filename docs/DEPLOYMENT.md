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

## Public demo on Render

The [public TRACE demo](https://trace-reconciliation.onrender.com/) runs on Render Free. Select **Enter demo** to open a synthetic workspace without a GitHub or Render account.

The [Render Blueprint](../render.yaml) defines one Free Docker Web Service. The root Dockerfile builds the static Next application and runs the same-origin Node API as an unprivileged user. The server binds to `0.0.0.0` on the supplied `PORT` and serves `/health`. SQLite uses a writable path in the container. Render terminates HTTPS, and TRACE uses the service's `RENDER_EXTERNAL_URL` to check request origins. Set `TRACE_ORIGIN` explicitly when deploying behind a different public origin. [Render Web Services](https://render.com/docs/web-services), [Docker on Render](https://render.com/docs/docker), [Render environment variables](https://render.com/docs/environment-variables).

1. In the Render dashboard, create a Blueprint from the `main` branch of `Giftedman1/trace`. Connect the GitHub repository so passing CI can trigger subsequent deployments.
2. Review the plan for one Free service with no paid resources. Use a workspace without a payment method so exhausted quotas pause service or builds instead of incurring overage charges.
3. After the first deploy, test the issued HTTPS endpoint from a clean browser session. Run the visitor smoke test from the repository root.

   ```sh
   node tests/public-demo.e2e.mjs https://trace-reconciliation.onrender.com
   ```

The service is configured with `TRACE_DEMO=true`, `TRACE_PUBLIC_DEMO=true`, `TRACE_DEMO_SIZE=420`, `TRACE_SECURE_COOKIE=true`, `AI_ENABLED=false` and `AI_ALLOW_CLOUD=false`. The image starts with demo access disabled before the Blueprint applies its settings. Render Free provides 512 MB of RAM and shares 750 instance hours per workspace each month. The instance sleeps after 15 minutes idle and normally needs about a minute to wake. SQLite files are discarded when Render restarts, redeploys or suspends the instance. The next visitor's workspace is generated from the seed. [Render Free limits](https://render.com/docs/free), [Render billing FAQ](https://render.com/docs/faq#all-of-my-services-run-on-free-instances-can-i-still-be-billed).

### What visitors can do

**Enter demo** loads the predefined records for 420 synthetic beneficiaries and six cycles into a new isolated workspace. Visitors can rerun reconciliation, filter cases, view payment evidence, generate rules summaries, save notes, resolve cases, inspect the audit trail, export reports and try workload planning. Use fictional details in notes. The public API blocks private sign-in and both stages of manual file import. File preview, field mapping, private accounts and live local Ollama belong to the local installation.

Each public demo cookie is secure, HTTP-only and first-party, with a one-hour lifetime. Use **User profile → End demo and discard changes**, then **Enter demo** for a clean workspace. The server discards the current workspace on exit and removes expired workspaces as new visitors enter. It caps active workspaces at 32 and gives each workspace five manual reconciliation runs in addition to its seed run. It also limits frequent demo entry and case writes.

### Investigation guidance

On each public case, **Generate rules summary** uses that case's evidence and relevant synthetic policy. **AI Evaluation** displays recorded Qwen outputs with their original synthetic holdout case IDs. The [product video](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4) shows a fresh local Qwen response, and [Local AI setup](LOCAL_AI_SETUP.md) explains how to generate one on your own installation.
