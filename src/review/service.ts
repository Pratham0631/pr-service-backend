import { buildAiInput, AiProviderError, type AiReviewer } from '../ai/types.js';
import { sanitizeAiFindings } from '../ai/validate.js';
import { runStaticAnalysis } from '../analysis/engine.js';
import type { FindingDraft } from '../analysis/types.js';
import type { AppConfig } from '../config.js';
import { upsertReviewComment } from '../github/comments.js';
import { GithubApiError } from '../github/errors.js';
import type { GithubClient } from '../github/types.js';
import type { Logger } from '../logger.js';
import { redactSecrets } from '../redact.js';
import { buildReport } from '../report/build.js';
import type { Report } from '../report/schema.js';

export interface ReviewRequest {
  owner: string;
  repo: string;
  pullNumber: number;
}

function sameIssue(left: FindingDraft, right: FindingDraft): boolean {
  if (left.file !== right.file || left.category !== right.category) return false;
  if (left.line !== null && left.line === right.line) return true;
  return left.evidence === right.evidence;
}

export async function reviewPullRequest(
  request: ReviewRequest,
  deps: {
    config: AppConfig;
    github: GithubClient;
    ai: AiReviewer;
    logger: Logger;
    now?: () => Date;
  },
): Promise<Report> {
  const [pullRequest, fileList] = await Promise.all([
    deps.github.getPullRequest(request.owner, request.repo, request.pullNumber),
    deps.github.listPullRequestFiles(request.owner, request.repo, request.pullNumber),
  ]);

  const analysis = runStaticAnalysis(fileList.files, {
    maxFiles: deps.config.maxFiles,
    maxPatchChars: deps.config.maxPatchChars,
  });
  const limitations = [...analysis.limitations];
  if (fileList.truncated) limitations.push(`Stopped after ${deps.config.maxPages} pages of changed files.`);
  if (fileList.skippedEntries > 0) {
    limitations.push(`Skipped ${fileList.skippedEntries} changed file(s) with malformed metadata.`);
  }

  let findings = analysis.findings;
  const aiMeta: Report['ai'] = {
    enabled: deps.config.aiEnabled,
    status: 'skipped',
    findingCount: 0,
    droppedCount: 0,
  };

  if (deps.config.aiEnabled) {
    try {
      const raw = await deps.ai.review(buildAiInput(`${request.owner}/${request.repo}`, request.pullNumber, analysis.analyzed));
      const sanitized = sanitizeAiFindings(raw, analysis.analyzed);
      aiMeta.status = sanitized.invalid ? 'invalid' : 'ok';
      aiMeta.droppedCount = sanitized.dropped;
      const accepted = sanitized.findings.filter((candidate) => !findings.some((existing) => sameIssue(existing, candidate)));
      aiMeta.findingCount = accepted.length;
      findings = [...findings, ...accepted];
      if (sanitized.dropped > 0) {
        limitations.push('Some AI findings were discarded because their evidence was not in the diff or the item was incomplete.');
      }
    } catch (error) {
      if (error instanceof AiProviderError && error.kind === 'unavailable') aiMeta.status = 'unavailable';
      else if (error instanceof AiProviderError && error.kind === 'invalid') aiMeta.status = 'invalid';
      else aiMeta.status = 'error';
      limitations.push('AI review did not complete. Deterministic findings are still included.');
      deps.logger.warn('AI review failed', {
        status: aiMeta.status,
        detail: redactSecrets(error instanceof Error ? error.message : 'unknown'),
      });
    }
  }

  const comments: Report['comments'] = { enabled: deps.config.postPrComments, status: 'skipped' };
  const report = buildReport({
    repository: `${request.owner}/${request.repo}`,
    pullRequest: request.pullNumber,
    headSha: pullRequest.headSha,
    findings,
    filesAnalyzed: analysis.analyzed.length,
    filesSkipped: analysis.filesSkipped,
    limitations,
    maxFindings: deps.config.maxFindings,
    analyzedAt: deps.now?.() ?? new Date(),
    ai: aiMeta,
    comments,
  });

  if (!deps.config.postPrComments) return report;

  try {
    const result = await upsertReviewComment(deps.github, request.owner, request.repo, request.pullNumber, report);
    report.comments = { enabled: true, status: result.status, ...(result.detail ? { detail: result.detail } : {}) };
  } catch (error) {
    if (error instanceof GithubApiError) {
      report.comments = { enabled: true, status: 'error', detail: redactSecrets(error.message).slice(0, 300) };
    } else {
      report.comments = { enabled: true, status: 'error', detail: 'comment_failed' };
    }
    report.limitations = [...report.limitations, 'The review comment was not posted.'];
    deps.logger.warn('PR comment failed', {
      detail: redactSecrets(error instanceof Error ? error.message : 'unknown'),
    });
  }

  return report;
}
