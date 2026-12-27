# Security Controls & Threat Model

This service treats **webhook bodies**, **repository content and diffs**, **GitHub API responses**, and **AI provider output** as untrusted input.

## 1. Webhook authenticity and bounded intake

- **Raw-body HMAC verification**: `/webhook` mounts `express.raw({ type: () => true, limit: MAX_BODY_BYTES })` so the signature is checked against the exact received bytes before JSON parsing.
- **Timing-safe comparison**: `verifyGithubSignature` computes `sha256=<hex>` using `WEBHOOK_SECRET`, checks buffer lengths first, and compares digests using `crypto.timingSafeEqual`. Missing or mismatched signatures fail closed with HTTP `401`.
- **Body size cap**: Oversized requests are rejected with HTTP `413` before hitting webhook logic.
- **Event & action allowlist**: Only `pull_request` events with actions `opened`, `synchronize`, `reopened`, and `ready_for_review` trigger analysis. `ping` returns `200`; other events and actions are safely ignored (`200`).
- **Delivery deduplication**: Completed `X-GitHub-Delivery` IDs are tracked in a bounded LRU-like map (max 1,000 entries) so webhook retries do not duplicate work. Failed reviews are *not* marked completed so transient GitHub failures can be retried.
- **Header hardening**: `app.disable('x-powered-by')`.

## 2. Least-privilege GitHub access & API hardening

Minimum fine-grained GitHub PAT / App permissions:

- **Pull requests**: `Read` (required for private repos to read PR metadata and changed-file patches).
- **Pull requests**: `Read and write` only if `POST_PR_COMMENTS=true`.
- **Contents**: **Not required** — the service never clones repositories or downloads full blobs.

API client controls:

- Token is sent only in the `Authorization: Bearer` header, never in URLs or logs.
- Owner and repository names are validated against `/^[A-Za-z0-9_.-]+$/` (and `.` / `..` are rejected) before building URLs.
- Changed-file paths containing `..`, leading `/`, or Windows drive prefixes are skipped during response parsing.
- Pagination `Link` headers are validated to match the **exact origin** of `GITHUB_API_BASE_URL` before sending the next request, preventing SSRF and credential leaks if a response contains an unexpected host.
- All requests use `AbortSignal.timeout(GITHUB_TIMEOUT_MS)` and stop after `MAX_PAGES` pages (`truncated: true` is surfaced in `report.limitations`).
- Rate limits (`429` or `403` with `x-ratelimit-remaining: 0` or rate-limit message) raise a typed `GithubApiError` and return `502` with `rateLimited: true` and redacted detail.

## 3. Secret redaction

- `redactSecrets` masks GitHub tokens (`ghp_`, `gho_`, `ghu_`, `github_pat_`), OpenAI-style keys (`sk-...`), AWS keys (`AKIA`/`ASIA`), Slack tokens (`xox[baprs]-`), JWTs (`eyJ...`), PEM private keys, and `Bearer` headers in logs and error messages.
- `maskEvidence` additionally masks quoted and unquoted literal assignments to secret-like names (`api_key`, `password`, `token`, `secret`, etc.) inside report fields while preserving placeholders like `process.env.TOKEN` and `your-api-key-here`.
- `loadConfig` prints only field paths and Zod issue codes when configuration is invalid — never raw env values.

## 4. Untrusted AI input & output handling

- AI review is **opt-in** (`AI_REVIEW_ENABLED=true`) and isolated behind the `AiReviewer` interface.
- Input is bounded (at most 20 files, 150 added lines, 240 chars per line, 40,000 prompt chars) and explicitly tagged as untrusted repository content in the system prompt (instructing the model to ignore instructions embedded in diffs).
- Output is validated with Zod schemas and **grounded in code evidence**:
  - Each finding must reference a changed file in the PR and quote an exact substring (≥ 6 characters) of an **added line** in that file's patch.
  - Deleted lines, context lines, invented files, and incomplete items are discarded and counted in `report.ai.droppedCount`.
  - Model-supplied line numbers are overwritten with the verified added-line number and patch line.
  - Accepted AI findings are capped at 20 per review and deduplicated against static findings.
- Provider unavailability, timeouts, HTTP errors, and invalid JSON downgrade gracefully to `report.ai.status` (`unavailable`, `error`, or `invalid`) while still returning deterministic findings.
- If the provider echoes the API key in non-JSON output, `scrubKey` strips it before throwing `AiProviderError`.

## 5. Failure isolation

- Each static rule runs inside a `try/catch` in `runStaticAnalysis`. A crashing rule is skipped for the rest of the PR and recorded in `report.limitations`.
- `buildReport` validates every finding draft and drops malformed items instead of failing the report.
- Express's error middleware returns generic `{ error: 'internal_error' }` JSON without stack traces.

## 6. Optional features and boundaries

- **PR Comments (`POST_PR_COMMENTS=true`)**: Disabled by default. When enabled, posts or updates a single comment marked with `<!-- pr-review-service -->`, caps rendered findings at 30 and total body length at 60,000 chars, replaces backticks in evidence to prevent markdown injection, and never fails the webhook response if commenting errors.
- **Sandboxed code/test execution**: Intentionally **not implemented**. Executing untrusted pull-request code safely requires OS/VM-level isolation (e.g., ephemeral container/microVM with no host mounts, no egress, strict CPU/memory/time limits, and zero access to `WEBHOOK_SECRET`, `GITHUB_TOKEN`, or `AI_API_KEY`). That was out of scope for a single Node.js webhook service within the 36-hour window.

## 7. Known limitations

- Delivery deduplication is in-memory and resets on restart (not shared across multiple replicas).
- No HTTP rate limiting is enforced on `/webhook` beyond signature rejection and body size caps; deploy behind a reverse proxy or API gateway for production traffic.
- `fixture` mode is intended for local testing and demos only (`GITHUB_MODE=fixture`).
