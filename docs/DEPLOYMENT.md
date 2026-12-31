# Run and deploy Trace

## Local without Docker

Install Node.js 22.14 or later. From the repository root run:

```sh
npm ci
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

The [public TRACE demo](https://trace-reconciliation.onrender.com/) runs on Render Free. Select **Explore sample data** for a preloaded demonstration or **Test with your own files** for an empty sandbox. Both are anonymous.

The [Render Blueprint](../render.yaml) defines one Free Docker Web Service. The root Dockerfile builds the static Next application and runs the same-origin Node API as an unprivileged user. The server binds to `0.0.0.0` on the supplied `PORT` and serves `/health`. Public workspaces use in-memory SQLite. Render terminates HTTPS, and TRACE uses the service's `RENDER_EXTERNAL_URL` to check request origins. Set `TRACE_ORIGIN` explicitly when deploying behind a different public origin. [Render Web Services](https://render.com/docs/web-services), [Docker on Render](https://render.com/docs/docker), [Render environment variables](https://render.com/docs/environment-variables).

1. In the Render dashboard, create a Blueprint from the `main` branch of `Giftedman1/trace`. Connect the GitHub repository so passing CI can trigger subsequent deployments.
2. Review the plan for one Free service with no paid resources. Use a workspace without a payment method so exhausted quotas pause service or builds instead of incurring overage charges.
3. After the first deploy, test the issued HTTPS endpoint from a clean browser session. Run the visitor smoke test from the repository root.

   ```sh
   node tests/public-demo.e2e.mjs https://trace-reconciliation.onrender.com
   ```

The service is configured with `TRACE_DEMO=true`, `TRACE_PUBLIC_DEMO=true`, `TRACE_DEMO_SIZE=420`, `TRACE_SECURE_COOKIE=true`, `AI_ENABLED=false` and `AI_ALLOW_CLOUD=false`. The image starts with demo access disabled before the Blueprint applies its settings. Render Free provides 512 MB of RAM and shares 750 instance hours per workspace each month. The instance sleeps after 15 minutes idle and normally needs about a minute to wake. Restarts, deploys and suspensions clear the in-memory database. [Render Free limits](https://render.com/docs/free), [Render billing FAQ](https://render.com/docs/faq#all-of-my-services-run-on-free-instances-can-i-still-be-billed).

### What visitors can do

**Explore sample data** loads the predefined records for 420 synthetic beneficiaries and six cycles into a new isolated workspace. **Test with your own files** enables bounded CSV and XLSX preview, mapping, import, replacement and deletion in a separate workspace. Both modes support reconciliation, case evidence, temporary notes, audit, reports and workload planning. Private sign-in and server-hosted inference remain disabled. [File sandbox guide](PUBLIC_SANDBOX.md)

Each public demo cookie is secure, HTTP-only and first-party, with a one-hour lifetime. Use **User profile → End demo and discard changes** to delete the workspace. A cleanup timer runs each minute and at workspace entry. The app caps active workspaces at 32, including at most 12 file sandboxes, and limits reconciliation runs, imports and case writes per workspace. Only the latest reconciliation result snapshot is retained publicly.

### Investigation guidance

On each public case, **Generate rules summary** uses that case's evidence and available guidance. On supported devices, [browser AI](BROWSER_AI.md) downloads model assets directly, runs Qwen through WebGPU on the visitor's device, and sends structured selections to TRACE for validation. **AI Evaluation** displays historical Qwen responses from the synthetic holdout. The [product video](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4) shows a fresh local Ollama response, and [Local AI setup](LOCAL_AI_SETUP.md) covers that separate installation.
