import { createHash } from 'node:crypto';
import type { FindingDraft } from '../analysis/types.js';
import { clip, maskEvidence } from '../redact.js';
import { findingSchema, reportSchema, type Finding, type Report, type Severity } from './schema.js';

const RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

const BASE_LIMITATIONS = [
  'Checks inspect added lines and pull request metadata. Unchanged code is not fully reviewed.',
  'Rules are heuristics and can miss defects or flag benign code. See docs/RULES.md.',
];

function findingId(draft: FindingDraft): string {
  const hash = createHash('sha256')
    .update(`${draft.ruleId}|${draft.file}|${draft.line ?? ''}|${draft.evidence}`)
    .digest('hex')
    .slice(0, 12);
  return `${draft.ruleId}:${hash}`;
}

function toFinding(draft: FindingDraft): Finding | null {
  const candidate = {
    id: findingId(draft),
    severity: draft.severity,
    category: draft.category,
    ruleId: clip(draft.ruleId, 100),
    title: clip(maskEvidence(draft.title), 200),
    file: clip(draft.file, 500),
    line: draft.line,
    patchLine: draft.patchLine,
    evidence: clip(maskEvidence(draft.evidence), 500),
    explanation: clip(maskEvidence(draft.explanation), 2000),
    suggestedFix: clip(maskEvidence(draft.suggestedFix), 1000),
    source: draft.source,
  };
  const parsed = findingSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

export function buildReport(input: {
  repository: string;
  pullRequest: number;
  headSha: string;
  findings: FindingDraft[];
  filesAnalyzed: number;
  filesSkipped: { path: string; reason: string }[];
  limitations: string[];
  analyzedAt?: Date;
  maxFindings: number;
  ai: Report['ai'];
  comments: Report['comments'];
}): Report {
  const mapped = input.findings.map(toFinding);
  const dropped = mapped.filter((finding) => finding === null).length;
  const findings = mapped.filter((finding): finding is Finding => finding !== null);
  findings.sort(
    (left, right) =>
      RANK[left.severity] - RANK[right.severity] ||
      left.file.localeCompare(right.file) ||
      (left.line ?? 0) - (right.line ?? 0) ||
      left.ruleId.localeCompare(right.ruleId),
  );

  const limitations = [...BASE_LIMITATIONS, ...input.limitations];
  if (findings.length > input.maxFindings) {
    findings.length = input.maxFindings;
    limitations.push(`Findings were truncated to ${input.maxFindings}.`);
  }
  if (dropped > 0) limitations.push(`${dropped} finding(s) failed schema validation and were dropped.`);

  const summary = { critical: 0, high: 0, medium: 0, low: 0, info: 0, total: findings.length };
  for (const finding of findings) summary[finding.severity] += 1;

  const report = {
    repository: input.repository,
    pullRequest: input.pullRequest,
    headSha: input.headSha,
    analyzedAt: (input.analyzedAt ?? new Date()).toISOString(),
    summary,
    findings,
    filesAnalyzed: input.filesAnalyzed,
    filesSkipped: input.filesSkipped,
    limitations,
    ai: input.ai,
    comments: input.comments,
  };

  const parsed = reportSchema.safeParse(report);
  if (!parsed.success) {
    throw new Error('report_validation_failed');
  }
  return parsed.data;
}
