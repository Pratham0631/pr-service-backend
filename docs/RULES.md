# Static Analysis Rules

All deterministic checks run on **changed-file metadata** and **added diff lines** extracted from GitHub pull request patches. They do not load full repository files or build an AST, so every rule is a heuristic with documented blind spots.

The live catalog is also served by `GET /rules`.

## Supported file types

- **Analyzed**: Text source files (`ts`, `tsx`, `js`, `jsx`, `mjs`, `cjs`, `py`, `go`, `java`, and other non-binary text files for secret/generic checks). Some rules scope further (for example, `validation.missing-request-validation` applies only to JS/TS files and `security.eval` checks Python `exec(` only on `.py` files).
- **Skipped**:
  - Binary assets (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.ico`, `.pdf`, `.zip`, `.gz`, `.wasm`, `.mp4`, `.woff`, `.woff2`, `.ttf`, `.eot`, `.exe`, `.dll`, `.so`, `.dylib`, `.bin`).
  - Lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`, `go.sum`).
  - Generated/vendored paths (`node_modules/`, `dist/`, `coverage/`, `*.min.js`, `*.min.css`, `*.map`, and any path containing `..`).
  - Files whose patch GitHub omitted (e.g., very large diffs or binary files) or whose patch exceeds `MAX_PATCH_CHARS`.
  - Files beyond `MAX_FILES`.

Skipped files are listed in `report.filesSkipped` with their reason.

## Rule catalog

### Secrets (`secret`)

| Rule ID | Severity | What it detects | Known limitations (FP / FN) |
| --- | --- | --- | --- |
| `secret.aws-access-key` | critical | `AKIA` / `ASIA` + 16 uppercase alphanumeric chars | Synthetic example keys matching the shape are flagged (FP). Does not validate against AWS. |
| `secret.private-key` | critical | `-----BEGIN ... PRIVATE KEY-----` PEM headers | Key bodies pasted without the header are missed (FN). |
| `secret.github-token` | critical | `ghp_`, `gho_`, `ghu_`, `github_pat_` tokens (20+ chars) | Revoked or synthetic tokens still match (FP). Not sent to GitHub to verify. |
| `secret.slack-token` | critical | `xox[baprs]-` tokens | Other Slack credential formats are missed (FN). |
| `secret.jwt` | critical | Three-segment `eyJ...` JWT literals | Synthetic JWT-shaped strings match (FP). Short or encrypted tokens are missed (FN). |
| `secret.generic-assignment` | high | Literal assignments to `api_key`, `access_key`, `client_secret`, `private_key`, `auth_token`, `password`, `passwd`, `secret`, `token` | Comment lines, placeholders, `process.env`, and `ALL_CAPS_IDENTIFIERS` are ignored. Secrets under unusual variable names are missed (FN). |

All detected values are masked by `maskEvidence` before entering reports, comments, or logs.

### Security (`security`)

| Rule ID | Severity | What it detects | Known limitations (FP / FN) |
| --- | --- | --- | --- |
| `security.eval` | high | `eval(` calls, and Python `exec(` in `.py` files | Indirect calls like `window['eval']` are missed (FN). Regex `.exec(` is intentionally ignored. |
| `security.function-constructor` | high | `new Function` and bare `Function(` calls | Aliased constructors are missed (FN). |
| `security.command-injection` | high | `shell: true`/`shell=True`, dynamic `exec`/`execSync` (template/concat), dynamic `os.system` | Commands assembled on an earlier line and passed by variable are missed (FN). |
| `security.sql-injection` | high | SQL keywords (`SELECT`/`INSERT`/`UPDATE`/`DELETE`/`DROP`) combined with `${`, `+ var`, Python f-string, `.format(`, or `%s`/`%(` | Static/parameterized queries are ignored. Multi-line dynamic SQL is missed (FN). Constant string concatenation may trigger (FP). |
| `security.tls-verification-disabled` | high | `rejectUnauthorized: false`, `verify=False`, `InsecureSkipVerify: true` | Custom wrappers disabling TLS elsewhere are missed (FN). |
| `security.dom-xss` | medium | `.innerHTML =` and `document.write(` | Pre-sanitized HTML still matches (FP). |
| `security.react-dangerous-html` | medium | `dangerouslySetInnerHTML` | Sanitized values passed to this prop still match (FP). |
| `security.insecure-random` | medium | `Math.random()` / `random.random()` on a line mentioning `token`, `password`, `secret`, `nonce`, `session`, or `key` | Random values generated on one line and reused as secrets later are missed (FN). |
| `security.path-traversal` | high | `readFile`/`readFileSync`/`createReadStream` with `${`, `+`, `req.`, or `request.` | Paths constructed on earlier lines are missed (FN). Validated `path.join` expressions can trigger (FP). |
| `security.pickle` | high | `pickle.load(` / `pickle.loads(` | Other unsafe deserializers (e.g., `marshal`) are not covered (FN). |
| `security.yaml-unsafe-load` | medium | `yaml.load(` / `yaml.unsafe_load(` without `SafeLoader`/`safe_load` on the same line | Safe loaders configured across multiple lines can trigger (FP). |
| `security.cors-wildcard-credentials` | high | Wildcard CORS origin (`*`) and `credentials: true` both added in the same file | Middleware split across files is missed (FN). |

### Bugs (`bug`)

| Rule ID | Severity | What it detects | Known limitations (FP / FN) |
| --- | --- | --- | --- |
| `bug.empty-catch` | medium | Empty `catch (...) {}` or Python `except ...: pass` blocks (single-line or immediately closed on next added line) | Logging on unchanged lines is invisible (FP). |
| `bug.assignment-in-condition` | high | Single `=` assignment inside `if (...)` | Assignments past nested parens are missed (FN). Intentional assignments still match (FP). |
| `bug.parseint-radix` | low | `parseInt(x)` without a second radix argument | `Number.parseInt` also matches. Variable radices are accepted. |
| `bug.unguarded-json-parse` | medium | `JSON.parse(` when the file patch has no `try {` block | A `try {` in an unchanged line or caller is invisible (FP). A `try {` elsewhere in the patch suppresses the rule (FN). |

### Input validation (`validation`)

| Rule ID | Severity | What it detects | Known limitations (FP / FN) |
| --- | --- | --- | --- |
| `validation.missing-request-validation` | medium | Added `req.body`, `req.query`, or `req.params` reads in JS/TS files with no visible schema/validator (`zod`, `joi`, `yup`, `valibot`, `validator`, `safeParse`, `schema.parse`, `express-validator`, `validate(`, or `if (!`) in the patch | Middleware validation in another file is invisible (FP). A weak `if (!value)` check suppresses the rule (FN). |

### Tests (`test`)

| Rule ID | Severity | What it detects | Known limitations (FP / FN) |
| --- | --- | --- | --- |
| `test.missing` | medium | Modified/added/renamed production source file with no changed test file whose name matches its stem | Existing tests that already cover the change or differently named test files are invisible (FP). |
| `test.skipped-only` | medium | Test file adding only skipped tests (`it.skip`, `test.skip`, `describe.skip`, `xit`, `xtest`) | Active tests in unchanged parts of the file are invisible (FP). |
| `test.no-assertion` | low | Test file adding an active test with no visible assertion (`expect(`, `assert(`, `should`, `self.assert`) | Custom assertion helpers are missed (FN). |

### Code quality (`quality`)

| Rule ID | Severity | What it detects | Known limitations (FP / FN) |
| --- | --- | --- | --- |
| `quality.debugger` | low | Non-comment `debugger` statements | Indirect or string-built references are not detected. |
| `quality.console-log` | low | Non-comment `console.log(` in non-test production source files | `console.error` and wrappers are not flagged. |
| `quality.loose-equality` | low | Non-comment `==` / `!=` except comparisons against `null` or `undefined` | Intentional coercion outside null checks still matches (FP). |
