# Debugging Notes & Trade-offs

This document records real defects found during implementation and continuation, the fixes applied, key trade-offs, and AI-assistance disclosure.

## Issues Found and Fixed

### 1. Reconciling duplicate/mid-refactor modules
- **Symptom**: Early drafts left stale files (`src/domain.ts`, `src/ai/reviewer.ts`, `src/analysis/model.ts`) alongside the newer module layout (`src/report/schema.ts`, `src/github/types.ts`, `src/ai/openai.ts`, `src/analysis/prepare.ts`), causing broken imports in `src/cli.ts` and four test files (`tests/ai.test.ts`, `tests/github-client.test.ts`, `tests/patch-and-report.test.ts`, `tests/rules.test.ts`).
- **Fix**: Removed the stale duplicates, updated `src/cli.ts` and the four test files to target the single unified architecture, and removed the mismatched `examples/github/example-org/demo-repo/pulls/42/pull.json` fixture so everything matched `createFixtureGithubClient` (`pulls/42.json` + `pulls/42/files.json`).

### 2. Cross-origin pagination link vulnerability (SSRF / token leak)
- **Symptom**: `createHttpGithubClient` followed any URL returned in a `Link: <...>; rel="next"` header while attaching `Authorization: Bearer <token>`.
- **Fix**: Moved `nextLink` into `src/github/parse.ts` and enforced exact origin matching (`http:`/`https:` and matching `new URL(baseUrl).origin`). Any cross-origin `next` link throws `GithubApiError(502)` before a request is sent.

### 3. `security.dom-xss` false positive on equality comparisons
- **Symptom**: Test `node.innerHTML === bio;` matched `/\.innerHTML\s*=/` and was reported as an HTML injection sink.
- **Fix**: Updated the regex to `/\.innerHTML\s*=(?!=)/` so `==` and `===` comparisons are ignored while assignments still trigger.

### 4. `bug.assignment-in-condition` false positive on `=` inside string literals
- **Symptom**: Test `if (status === "a=b") {` triggered `bug.assignment-in-condition` because `a=b` matched the single-equals check.
- **Fix**: Added `stripStringLiterals()` before checking the condition so quoted strings (`'...'`, `"..."`, `` `...` ``) do not trigger false positives.

### 5. `bug.unguarded-json-parse` false negative from substring `try`
- **Symptom**: `file.patch.includes('try')` suppressed the rule whenever the patch contained words like `retry`, `entry`, or `country`.
- **Fix**: Changed the guard to `/\btry\s*\{/.test(file.patch)` so only an actual `try {` block suppresses the warning.

### 6. Unmasked bare secret assignments & partial prefix leaks in logs
- **Symptom**: `secret.generic-assignment` detected unquoted assignments like `password=supersecretbarevalue123`, but `maskEvidence` only masked quoted values. Additionally, `redactSecrets` left the first 4 and last 2 characters of high-confidence tokens (e.g., `ghp_…[REDACTED]…yz`) in error messages and logs.
- **Fix**: Added `GENERIC_BARE_ASSIGNMENT` masking to `maskEvidence` (preserving placeholders and `process.env`), added OpenAI-style `sk-` keys to `HIGH_CONFIDENCE`, and changed `redactSecrets` to replace high-confidence secrets entirely with `[REDACTED]` while keeping type-preserving partial masking only in report `evidence`.

### 7. AI evidence grounding allowed deleted/context lines
- **Symptom**: `sanitizeAiFindings` accepted an AI finding if `evidence` appeared anywhere in `file.patch` (including deleted `-` lines or unchanged context lines), emitting `line: null`.
- **Fix**: Required `evidence` to match an **added line** in `file.addedLines`, ensuring every accepted AI finding has verified `line` and `patchLine` numbers. Also added fenced JSON string handling and explicit `apiKey` scrubbing on non-JSON provider error messages.

### 8. Resilience when a static rule throws
- **Symptom**: An exception thrown by a single rule aborted `runStaticAnalysis` for the entire PR.
- **Fix**: Wrapped each `rule.check` call in `try/catch` inside `src/analysis/engine.ts`, tracked failed rule IDs to avoid duplicate warnings across files, and recorded a limitation message so remaining rules still run.

### 9. Test-only bugs caught by Vitest & Supertest
- **Supertest Buffer serialization**: Passing a `Buffer` with `Content-Type: application/json` to Supertest caused Superagent to JSON-serialize it as `{"type":"Buffer","data":[...]}` (34 bytes instead of 2), causing every signed webhook test to return `401`. Passing `rawBody.toString('utf8')` sent the exact signed bytes.
- **Pagination URL match**: `url.includes('page=1')` matched `per_page=100&page=2`; tightened to `url.includes('&page=1')`.

### 10. Minor path traversal & comment limitation cleanup
- Normalized backslashes before checking `..`, leading `/`, or drive prefixes in `parsePullRequestFiles` (and sanitized `previous_filename`), rejected `.` / `..` in `assertRepoSegment`, and removed a dead `limitations.push` in `src/review/service.ts` when PR commenting fails.

### 11. `previous_filename: null` caused all fixture files to be skipped
- **Symptom**: Running the live server in `GITHUB_MODE=fixture` and sending `node scripts/send-sample.mjs` returned HTTP `200` with `findings: []` and `"Skipped 12 changed file(s) with malformed metadata."`
- **Root cause**: `src/demo.ts` serialized `previous_filename: null` into `examples/github/.../files.json`, while `fileSchema` in `src/github/parse.ts` defined `previous_filename` as `.optional()` instead of `.nullable().optional()`.
- **Fix**: Allowed `null` in `fileSchema.previous_filename`, omitted unset `previous_filename` in `src/demo.ts`, regenerated examples, added a unit test covering `previous_filename: null`, and verified the live `send-sample.mjs` response now returns all 26 findings.

## Design Trade-offs

- **Diff-only heuristics vs. AST/full-repo scanning**: Faster, deterministic, and avoids requesting `Contents` permission, at the cost of cross-file blind spots (documented in `docs/RULES.md`).
- **In-memory delivery deduplication**: Simple with zero external dependencies for a single-instance service; not shared across restarts or horizontal replicas.
- **No `Octokit` dependency**: A thin `fetch`-based client keeps the dependency surface minimal (`dotenv`, `express`, `zod`) and makes pagination, timeouts, origin checks, and rate-limit redaction explicit and easy to mock in tests.
- **No sandboxed code execution**: Safely executing untrusted PR tests requires container/VM isolation beyond the scope of a 36-hour single-service assignment.

## AI Assistance Disclosure

AI coding assistants (Cursor initially, then Antigravity to finish refactoring, bug fixing, tests, and documentation) were used during development. All generated code, static rules, security controls, and tests were reviewed, verified locally with `npm run typecheck`, `npm run build`, `npm test`, `npm run demo`, and CLI smoke tests.
