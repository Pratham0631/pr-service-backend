# PR Review Service

A Node.js and TypeScript REST service that receives GitHub pull request webhooks, verifies raw-body HMAC signatures, fetches PR metadata and changed-file patches through the GitHub REST API, runs deterministic static checks across security, secrets, bugs, input validation, tests, and code quality, and optionally merges evidence-grounded AI findings into a single schema-validated JSON report.

## Prerequisites

- **Node.js** `>= 20` (tested on `v22.13.0`)
- **npm** `>= 10` (tested on `11.1.0`)

## Installation

```bash
npm install
cp .env.example .env
```

On PowerShell:

```powershell
Copy-Item .env.example .env
```

Edit `.env` and set `WEBHOOK_SECRET` to a random value. Never commit `.env` or any real credentials.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the service with watch mode (`tsx watch src/index.ts`). |
| `npm start` | Start the service (`tsx src/index.ts`). |
| `npm run build` | Compile TypeScript (`src/`) to `dist/`. |
| `npm run typecheck` | Type-check `src/` and `tests/` with strict settings. |
| `npm test` | Run the Vitest unit and integration test suite (9 files, 42 tests). |
| `npm run demo` | Regenerate synthetic fixtures, webhook payload, and `examples/sample-report.json`. |
| `npx tsx src/cli.ts --fixture examples/github example-org demo-repo 42` | Analyze a fixture PR directly from the command line. |
| `node scripts/sign-webhook.mjs examples/webhook-payload.json` | Print the `X-Hub-Signature-256` header for a payload using `WEBHOOK_SECRET`. |
| `node scripts/send-sample.mjs` | Send the signed sample webhook to `http://127.0.0.1:$PORT/webhook`. |

> Note: On Windows PowerShell with npm 11, invoke the CLI directly with `npx tsx src/cli.ts --fixture ...` (npm may consume `--` before forwarding flags to `npm run analyze`).

## Local Demo (No GitHub Token Required)

1. Set `GITHUB_MODE=fixture` and `WEBHOOK_SECRET=demo-secret` in `.env` (or export them in your shell).
2. Run `npm run demo` to ensure fixtures and `examples/sample-report.json` are generated.
3. Start the server: `npm start`.
4. In another terminal, send a signed webhook: `node scripts/send-sample.mjs`.
5. The server responds with HTTP `200` and `{ "report": { ... } }` containing 26 synthetic findings (2 critical, 7 high, 12 medium, 5 low) with all credentials masked.

## Configuration

All variables are validated at startup with Zod in [src/config.ts](src/config.ts). Placeholder values live in [.env.example](.env.example).

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listen port. |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, or `error`. |
| `WEBHOOK_SECRET` | *(required)* | Shared secret used to verify `X-Hub-Signature-256`. |
| `GITHUB_TOKEN` | `""` | Optional for public repos; required for private repos or posting comments. |
| `GITHUB_API_BASE_URL` | `https://api.github.com` | Base URL for GitHub REST API (or local mock server). |
| `GITHUB_TIMEOUT_MS` | `10000` | Per-request timeout for GitHub API calls. |
| `GITHUB_MODE` | `live` | `live` uses GitHub REST API; `fixture` reads `GITHUB_FIXTURE_ROOT`. |
| `GITHUB_FIXTURE_ROOT` | `examples/github` | Root directory for fixture mode (`<owner>/<repo>/pulls/<n>.json` and `<n>/files.json`). |
| `MAX_BODY_BYTES` | `1048576` | Max webhook body size (1 MiB). Oversized bodies return `413`. |
| `MAX_FILES` | `100` | Max changed files analyzed per PR. |
| `MAX_PATCH_CHARS` | `200000` | Max patch size per file before skipping content checks. |
| `MAX_PAGES` | `10` | Max GitHub pagination pages fetched for changed files. |
| `MAX_FINDINGS` | `200` | Max findings kept in the report. |
| `AI_REVIEW_ENABLED` | `false` | Enables optional OpenAI-compatible AI review. |
| `AI_BASE_URL` | `https://api.openai.com/v1` | OpenAI-compatible API base URL. |
| `AI_API_KEY` | `""` | API key for the AI provider. Never logged or included in errors. |
| `AI_MODEL` | `gpt-4o-mini` | Model identifier sent to `/chat/completions`. |
| `AI_TIMEOUT_MS` | `20000` | Request timeout for the AI provider. |
| `POST_PR_COMMENTS` | `false` | Optional: upserts a single marker comment (`<!-- pr-review-service -->`) on the PR. |

### Minimum GitHub Permissions

Using a fine-grained personal access token or GitHub App:

- **Pull requests**: `Read` (required for private repos to fetch PR metadata and changed files/patches).
- **Pull requests**: `Read and write` only when `POST_PR_COMMENTS=true`.
- **Contents**: Not required. The service never clones repos or reads full file blobs.

## API Endpoints

- `GET /health` → `{ "status": "ok" }`
- `GET /rules` → `{ "rules": [{ id, category, description, limitation }, ...] }`
- `POST /webhook` → verifies `X-Hub-Signature-256` against the raw body:
  - `401` invalid or missing signature
  - `413` body exceeds `MAX_BODY_BYTES`
  - `400` malformed JSON or missing required PR fields
  - `200` `ping`, unsupported events, unsupported PR actions (`opened`, `synchronize`, `reopened`, `ready_for_review` are supported), duplicate delivery IDs, or completed review `{ report }`
  - `502` GitHub API error (includes `rateLimited: boolean`, redacted detail)
  - `500` unexpected internal error (no stack trace leaked)

## Report Schema

Reports are validated with `reportSchema` in [src/report/schema.ts](src/report/schema.ts). Representative synthetic files live in:

- [examples/webhook-payload.json](examples/webhook-payload.json) — example GitHub webhook payload
- [examples/pull-request.json](examples/pull-request.json) — example changed-file input
- [examples/sample-report.json](examples/sample-report.json) — generated analysis report

Each finding contains:

- `id` — stable hash of rule, file, line, and evidence
- `severity` — `critical | high | medium | low | info`
- `category` — `bug | security | secret | validation | test | quality`
- `ruleId` — static rule ID or `ai.review`
- `title`, `file`, `line`, `patchLine` (new-file and patch line numbers when available)
- `evidence` — masked snippet from the added line
- `explanation` — why it matters
- `suggestedFix` — concrete remediation guidance
- `source` — `static | ai`

Reports also include `summary`, `filesAnalyzed`, `filesSkipped` (missing patches, binary/lock/generated files, limit exceeded), `limitations`, `ai` status (`skipped | ok | unavailable | invalid | error`, `findingCount`, `droppedCount`), and `comments` status (`skipped | created | updated | error`).

## Architecture

```text
src/
  index.ts                 Server entrypoint, graceful shutdown
  app.ts                   Express app (/health, /rules, raw-body /webhook, error handler)
  config.ts                Zod-validated env config
  logger.ts / redact.ts    Structured logger & secret/evidence redaction
  webhook/                 HMAC verification, event parsing, Express handler
  github/                  REST client, fixture client, strict parsers, comment upsert
  analysis/                Patch line mapper, file classifier, resilient rule engine
  analysis/rules/          Deterministic rules (secrets, security, cors, bugs, validation, tests, quality)
  ai/                      Isolated OpenAI-compatible adapter & strict evidence validator
  report/                  Zod schema & report builder (masking, sorting, capping)
  review/service.ts        Orchestrates fetch → static analysis → AI → report → optional comment
  cli.ts / demo.ts         Local fixture CLI and example generator
tests/                     Unit and integration tests (Vitest + Supertest)
```

## Optional Features & Trade-offs

- **PR comments** (`POST_PR_COMMENTS=true`): Implemented behind a config flag. Upserts one comment identified by `<!-- pr-review-service -->`, caps rendered findings at 30 and total length at 60,000 chars, escapes backticks in evidence, and fails gracefully without breaking webhook responses.
- **Sandboxed test execution**: Intentionally omitted. Safely running untrusted PR code requires container/microVM isolation with no access to host credentials or service secrets; see [docs/SECURITY.md](docs/SECURITY.md).
- **Heuristic diff-only analysis**: Fast and needs zero `Contents` permission, but cannot perform full cross-file taint tracking or AST parsing. Every rule's false positives and false negatives are documented in [docs/RULES.md](docs/RULES.md).

## Supporting Documentation

- [docs/RULES.md](docs/RULES.md) — supported file types, rule catalog, false-positive/false-negative notes
- [docs/SECURITY.md](docs/SECURITY.md) — threat model, signature verification, redaction, AI defenses, GitHub hardening
- [docs/DEBUGGING.md](docs/DEBUGGING.md) — issues discovered and fixed, engineering trade-offs, and AI-assistance disclosure
