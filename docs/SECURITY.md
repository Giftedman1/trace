# Security and data handling

Trace is intended for demonstrations with synthetic and anonymised records. Review access controls, data retention and organisational policy before onboarding real beneficiary data.

## MVP controls

- The local server listens on loopback by default. The public-facing process needs a configured host, canonical origin and TLS termination.
- The default login is an isolated synthetic workspace. Each demo session has its own source records, cases and credentials for the duration of the session.
- Configured users authenticate with environment-provided scrypt password digests. Low-privilege users receive server-side access checks. An investigator's case access is scoped to assignments.
- Session tokens are generated with the platform random generator, stored as digests and sent in HTTP-only cookies. On an HTTPS deployment use Secure cookies.
- Mutating requests use same-origin checks. Keep the public UI and API on the same domain.
- File imports enforce size, format, row limits and uniqueness rules and use a preview/commit workflow. CSV strings that may be interpreted as formulas are escaped on export.
- Workspace identifiers scope database operations. Notes, case updates and import history are auditable. Database operators with file access can modify the underlying data.
- AI is disabled by default. For external AI, review the provider contract, disclosure rules, data transfer and retention before enabling it.
- The native Ollama route requires loopback, an installed tagged model with local weight metadata, and a network request with redirects disabled. Local operation sets `OLLAMA_NO_CLOUD=1`. The benchmark forces the local provider and strips direct identifiers and prose. Run public demonstration mode with a fresh database and downloads disabled for private records.

## Production review

Use a managed identity service or SSO, scoped organisation-level memberships, regular access reviews and operational monitoring. Add tested backup and restore, credential rotation, policy administration, retention and deletion controls, and a security review before processing regulated records. Session expiration removes access and leaves the stored workspace in SQLite pending operator cleanup. Review spreadsheet parsing and request-rate limits against the deployment's threat model. The MVP uses application-level audit controls and a conventional database administrator can edit its storage.
