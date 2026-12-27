import type { Report } from '../report/schema.js';
import type { GithubClient } from './types.js';

export const COMMENT_MARKER = '<!-- pr-review-service -->';

export interface CommentResult {
  status: 'created' | 'updated' | 'error';
  detail?: string;
}

export function renderReviewComment(report: Report): string {
  const lines = [
    COMMENT_MARKER,
    `## Automated review for PR #${report.pullRequest}`,
    '',
    `Head: \`${report.headSha}\``,
    `Findings: ${report.summary.total} (critical ${report.summary.critical}, high ${report.summary.high}, medium ${report.summary.medium}, low ${report.summary.low}, info ${report.summary.info})`,
    '',
  ];

  const shown = report.findings.slice(0, 30);
  for (const finding of shown) {
    const location = finding.line ? `${finding.file}:${finding.line}` : finding.file;
    const evidence = finding.evidence.replace(/`/g, "'").replace(/\s+/g, ' ');
    lines.push(`### ${finding.severity} — ${finding.title}`);
    lines.push('');
    lines.push(`- File: \`${location}\``);
    lines.push(`- Rule: \`${finding.ruleId}\` (${finding.source})`);
    lines.push(`- Evidence: \`${evidence}\``);
    lines.push(`- ${finding.explanation}`);
    lines.push(`- Suggested fix: ${finding.suggestedFix}`);
    lines.push('');
  }

  if (report.findings.length > shown.length) {
    lines.push(`${report.findings.length - shown.length} additional findings were omitted from this comment.`);
    lines.push('');
  }

  lines.push(
    'Generated from deterministic checks and evidence-backed AI findings. Heuristics can miss defects or flag benign code.',
  );
  let body = lines.join('\n');
  if (body.length > 60_000) {
    body = `${body.slice(0, 59_000)}\n\n[truncated]`;
  }
  return body;
}

export async function upsertReviewComment(
  github: GithubClient,
  owner: string,
  repo: string,
  pullNumber: number,
  report: Report,
): Promise<CommentResult> {
  if (!github.listIssueComments || !github.createIssueComment || !github.updateIssueComment) {
    return { status: 'error', detail: 'GitHub client cannot post comments' };
  }

  const body = renderReviewComment(report);
  const comments = await github.listIssueComments(owner, repo, pullNumber);
  const existing = comments.find((comment) => comment.body.includes(COMMENT_MARKER));
  if (existing) {
    await github.updateIssueComment(owner, repo, existing.id, body);
    return { status: 'updated' };
  }
  await github.createIssueComment(owner, repo, pullNumber, body);
  return { status: 'created' };
}
