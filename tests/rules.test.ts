import { describe, expect, it } from 'vitest';
import { runStaticAnalysis } from '../src/analysis/engine.js';
import type { PullRequestFile } from '../src/github/types.js';
import { file } from './helpers.js';

function ruleIds(filename: string, lines: string[]): string[] {
  return runStaticAnalysis([file(filename, lines)], { maxFiles: 20, maxPatchChars: 10_000 }).findings.map(
    (finding) => finding.ruleId,
  );
}

describe('static rules', () => {
  it('flags high-confidence secrets and ignores placeholders', () => {
    const ids = ruleIds('src/config/secrets.ts', [
      'const awsKey = "AKIA1234567890ABCDEF";',
      'const github = "ghp_1234567890abcdefghijklmnopqrstuvwxyz";',
      'const slack = "xoxb-1234567890-abcdefghij";',
      'const password = "super-secret-value";',
      'const placeholder = "your-api-key-here";',
      'const fromEnv = process.env.TOKEN;',
      '// leaked AKIA1234567890ABCDEF',
    ]);
    expect(ids).toContain('secret.aws-access-key');
    expect(ids).toContain('secret.github-token');
    expect(ids).toContain('secret.slack-token');
    expect(ids).toContain('secret.generic-assignment');
    expect(ids.filter((id) => id === 'secret.aws-access-key')).toHaveLength(2);
    expect(ids).not.toContain('secret.private-key');
  });

  it('flags a private key header and hardcoded JWT', () => {
    expect(ruleIds('src/keys.ts', ['-----BEGIN OPENSSH PRIVATE KEY-----'])).toContain('secret.private-key');
    expect(ruleIds('src/jwt.ts', ['const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijkl";'])).toContain(
      'secret.jwt',
    );
  });

  it('flags representative security issues and ignores safe patterns', () => {
    expect(ruleIds('src/run.ts', ['eval(req.body.code)'])).toContain('security.eval');
    expect(ruleIds('src/run.ts', ['const fn = new Function(req.body.code)'])).toContain('security.function-constructor');
    expect(ruleIds('src/run.ts', ['exec(`ls ${req.query.path}`);'])).toContain('security.command-injection');
    expect(ruleIds('src/run.ts', ['exec("git status");'])).not.toContain('security.command-injection');
    expect(ruleIds('src/db.ts', ['db.query("SELECT * FROM users WHERE id = " + req.params.id);'])).toContain(
      'security.sql-injection',
    );
    expect(ruleIds('src/db.ts', ['db.query("SELECT * FROM users WHERE id = $1", [req.params.id]);'])).not.toContain(
      'security.sql-injection',
    );
    expect(ruleIds('src/view.ts', ['node.innerHTML = bio;'])).toContain('security.dom-xss');
    expect(ruleIds('src/view.ts', ['node.innerHTML === bio;'])).not.toContain('security.dom-xss');
    expect(ruleIds('src/view.tsx', ['return <div dangerouslySetInnerHTML={{ __html: bio }} />;'])).toContain(
      'security.react-dangerous-html',
    );
    expect(ruleIds('src/net.ts', ['https.get(url, { rejectUnauthorized: false });'])).toContain(
      'security.tls-verification-disabled',
    );
    expect(ruleIds('src/auth.ts', ['return "session-" + Math.random();'])).toContain('security.insecure-random');
    expect(ruleIds('src/ui.ts', ['const opacity = Math.random();'])).not.toContain('security.insecure-random');
    expect(ruleIds('src/files.ts', ['fs.readFileSync(base + req.query.path);'])).toContain('security.path-traversal');
    expect(ruleIds('jobs/backup.py', ['subprocess.run(cmd, shell=True)'])).toContain('security.command-injection');
    expect(ruleIds('jobs/load.py', ['pickle.loads(request.data)'])).toContain('security.pickle');
    expect(ruleIds('jobs/load.py', ['yaml.load(request.data)'])).toContain('security.yaml-unsafe-load');
    expect(ruleIds('jobs/load.py', ['yaml.safe_load(request.data)'])).not.toContain('security.yaml-unsafe-load');
  });

  it('flags wildcard CORS only when credentials are also enabled', () => {
    expect(ruleIds('src/app.ts', ["origin: '*'", 'credentials: true'])).toContain('security.cors-wildcard-credentials');
    expect(ruleIds('src/app.ts', ["origin: '*'", 'credentials: false'])).not.toContain('security.cors-wildcard-credentials');
  });

  it('flags bug patterns and accepts safe alternatives', () => {
    expect(ruleIds('src/auth.ts', ['if (req.body.admin = true) {'])).toContain('bug.assignment-in-condition');
    expect(ruleIds('src/auth.ts', ['if (req.body.admin === true) {'])).not.toContain('bug.assignment-in-condition');
    expect(ruleIds('src/auth.ts', ['if (status === "a=b") {'])).not.toContain('bug.assignment-in-condition');
    expect(ruleIds('src/auth.ts', ['try { risky(); } catch (err) {}'])).toContain('bug.empty-catch');
    expect(ruleIds('src/page.ts', ['const page = parseInt(req.query.page);'])).toContain('bug.parseint-radix');
    expect(ruleIds('src/page.ts', ['const page = parseInt(req.query.page, 10);'])).not.toContain('bug.parseint-radix');
    expect(ruleIds('src/body.ts', ['const payload = JSON.parse(req.body.raw);'])).toContain('bug.unguarded-json-parse');
    // Regression check: words like "retry" or "entry" must not suppress unguarded JSON.parse.
    expect(ruleIds('src/body.ts', ['const retry = true;', 'const payload = JSON.parse(req.body.raw);'])).toContain(
      'bug.unguarded-json-parse',
    );
    expect(ruleIds('src/body.ts', ['try {', '  return JSON.parse(raw);', '} catch (err) { throw err; }'])).not.toContain(
      'bug.unguarded-json-parse',
    );
  });

  it('flags request input with no visible guard and accepts a schema parse', () => {
    expect(ruleIds('src/login.ts', ['const { username } = req.body;', 'res.send(username);'])).toContain(
      'validation.missing-request-validation',
    );
    expect(
      ruleIds('src/login.ts', [
        'const parsed = schema.safeParse(req.body);',
        'if (!parsed.success) return res.status(400).end();',
      ]),
    ).not.toContain('validation.missing-request-validation');
  });

  it('flags missing, skipped, and assertion-free tests', () => {
    const files: PullRequestFile[] = [
      file('src/billing.ts', ['export function total(cents: number) { return cents / 100; }'], { status: 'modified' }),
      file('src/billing.test.ts', ['test("total", () => { expect(total(100)).toBe(1); });']),
      file('src/invoices.ts', ['export const tax = 0.2;']),
      file('tests/skipped.test.ts', ['it.skip("later", () => {});']),
      file('src/format.test.ts', ['test("runs", () => { format(1); });']),
    ];

    const result = runStaticAnalysis(files, { maxFiles: 20, maxPatchChars: 5000 });
    const missing = result.findings.filter((finding) => finding.ruleId === 'test.missing').map((finding) => finding.file);
    expect(missing).toContain('src/invoices.ts');
    expect(missing).not.toContain('src/billing.ts');
    expect(result.findings.map((finding) => finding.ruleId)).toContain('test.skipped-only');
    expect(result.findings.map((finding) => finding.ruleId)).toContain('test.no-assertion');
  });

  it('flags debugger, console.log, and loose equality outside tests', () => {
    expect(ruleIds('src/billing.ts', ['console.log(cents);', 'debugger;', 'if (a == b) return;'])).toEqual(
      expect.arrayContaining(['quality.console-log', 'quality.debugger', 'quality.loose-equality']),
    );
    expect(ruleIds('src/billing.ts', ['if (a == null) return;'])).not.toContain('quality.loose-equality');
    expect(ruleIds('src/billing.test.ts', ['console.log("debug");'])).not.toContain('quality.console-log');
  });

  it('skips patch content analysis when GitHub omits the patch or file is binary/lockfile', () => {
    const files: PullRequestFile[] = [
      {
        filename: 'src/reports/export.ts',
        status: 'modified',
        additions: 400,
        deletions: 1,
        patch: null,
        previousFilename: null,
      },
      {
        filename: 'assets/logo.png',
        status: 'added',
        additions: 0,
        deletions: 0,
        patch: null,
        previousFilename: null,
      },
      {
        filename: 'package-lock.json',
        status: 'modified',
        additions: 500,
        deletions: 100,
        patch: '@@ -1 +1 @@\n+const password = "should-be-ignored";\n',
        previousFilename: null,
      },
    ];
    const result = runStaticAnalysis(files, { maxFiles: 10, maxPatchChars: 100 });
    expect(result.filesSkipped.map((item) => item.reason)).toEqual(['patch omitted', 'binary file', 'lock file']);
    expect(result.findings.map((finding) => finding.ruleId)).toEqual(['test.missing']);
  });

  it('records a limitation and continues when a rule throws', () => {
    const result = runStaticAnalysis([file('src/a.ts', ['const ready = true;'])], {
      maxFiles: 10,
      maxPatchChars: 1000,
      rules: [
        {
          id: 'bug.broken',
          category: 'bug',
          description: 'test rule',
          limitation: 'throws',
          check: () => {
            throw new Error('boom');
          },
        },
        {
          id: 'quality.ok',
          category: 'quality',
          description: 'still runs',
          limitation: 'none',
          check: (candidate) => [
            {
              source: 'static',
              ruleId: 'quality.ok',
              severity: 'info',
              category: 'quality',
              title: 'Still ran',
              file: candidate.filename,
              line: 1,
              patchLine: 2,
              evidence: 'const ready = true;',
              explanation: 'Rule engine kept running.',
              suggestedFix: 'None.',
            },
          ],
        },
      ],
    });
    expect(result.findings.map((item) => item.ruleId)).toEqual(['quality.ok']);
    expect(result.limitations).toEqual(['Rule bug.broken failed on this pull request and was skipped.']);
  });
});
