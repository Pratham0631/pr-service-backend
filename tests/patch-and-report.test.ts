import { describe, expect, it } from 'vitest';
import { buildReport } from '../src/report/build.js';
import { reportSchema } from '../src/report/schema.js';

describe('report builder', () => {
  it('redacts secrets, sorts by severity, and matches the schema', () => {
    const report = buildReport({
      repository: 'example-org/demo-repo',
      pullRequest: 42,
      headSha: 'abc123deadbeef',
      maxFindings: 10,
      filesAnalyzed: 1,
      filesSkipped: [],
      limitations: [],
      ai: { enabled: false, status: 'skipped', findingCount: 0, droppedCount: 0 },
      comments: { enabled: false, status: 'skipped' },
      analyzedAt: new Date('2026-12-27T00:00:00.000Z'),
      findings: [
        {
          source: 'static',
          ruleId: 'quality.console-log',
          severity: 'low',
          category: 'quality',
          title: 'console.log in production code',
          file: 'src/billing.ts',
          line: 2,
          patchLine: 2,
          evidence: 'console.log(cents);',
          explanation: 'Logging.',
          suggestedFix: 'Use the application logger.',
        },
        {
          source: 'static',
          ruleId: 'secret.generic-assignment',
          severity: 'high',
          category: 'secret',
          title: 'Possible hardcoded secret',
          file: 'src/config/secrets.ts',
          line: 4,
          patchLine: 4,
          evidence: 'const password = "super-secret-value";',
          explanation: 'A password is assigned a literal.',
          suggestedFix: 'Load the password from the environment.',
        },
        {
          source: 'static',
          ruleId: 'secret.github-token',
          severity: 'critical',
          category: 'secret',
          title: 'Possible GitHub token',
          file: 'src/config/secrets.ts',
          line: 2,
          patchLine: 2,
          evidence: 'const github = "ghp_1234567890abcdefghijklmnopqrstuvwxyz";',
          explanation: 'Token in the diff.',
          suggestedFix: 'Revoke it.',
        },
      ],
    });

    expect(reportSchema.safeParse(report).success).toBe(true);
    expect(report.findings.map((finding) => finding.severity)).toEqual(['critical', 'high', 'low']);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('super-secret-value');
    expect(serialized).not.toContain('ghp_1234567890abcdefghijklmnopqrstuvwxyz');
    expect(report.findings[0]?.evidence).toContain('[REDACTED]');
    expect(report.summary).toEqual({ total: 3, critical: 1, high: 1, medium: 0, low: 1, info: 0 });
  });

  it('truncates findings above maxFindings and records a limitation', () => {
    const report = buildReport({
      repository: 'example-org/demo-repo',
      pullRequest: 1,
      headSha: 'abc',
      maxFindings: 1,
      filesAnalyzed: 1,
      filesSkipped: [],
      limitations: [],
      ai: { enabled: false, status: 'skipped', findingCount: 0, droppedCount: 0 },
      comments: { enabled: false, status: 'skipped' },
      findings: [
        {
          source: 'static',
          ruleId: 'quality.debugger',
          severity: 'low',
          category: 'quality',
          title: 'Debugger statement',
          file: 'src/a.ts',
          line: 1,
          patchLine: 1,
          evidence: 'debugger;',
          explanation: 'Pauses execution.',
          suggestedFix: 'Remove it.',
        },
        {
          source: 'static',
          ruleId: 'quality.console-log',
          severity: 'low',
          category: 'quality',
          title: 'console.log in production code',
          file: 'src/b.ts',
          line: 1,
          patchLine: 1,
          evidence: 'console.log(1);',
          explanation: 'Noisy.',
          suggestedFix: 'Remove it.',
        },
      ],
    });
    expect(report.findings).toHaveLength(1);
    expect(report.summary.total).toBe(1);
    expect(report.limitations.some((item) => item.includes('truncated'))).toBe(true);
  });

  it('drops malformed finding drafts without crashing the report', () => {
    const report = buildReport({
      repository: 'example-org/demo-repo',
      pullRequest: 1,
      headSha: 'abc',
      maxFindings: 10,
      filesAnalyzed: 1,
      filesSkipped: [],
      limitations: [],
      ai: { enabled: false, status: 'skipped', findingCount: 0, droppedCount: 0 },
      comments: { enabled: false, status: 'skipped' },
      findings: [
        {
          source: 'static',
          ruleId: 'quality.debugger',
          severity: 'low',
          category: 'quality',
          title: 'Empty evidence should drop',
          file: 'src/a.ts',
          line: 1,
          patchLine: 1,
          evidence: '   ',
          explanation: 'Invalid draft.',
          suggestedFix: 'Fix.',
        },
      ],
    });
    expect(report.findings).toHaveLength(0);
    expect(report.limitations.some((item) => item.includes('failed schema validation'))).toBe(true);
  });
});
