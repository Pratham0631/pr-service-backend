import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createOpenAiReviewer } from './ai/openai.js';
import { loadConfig } from './config.js';
import { sampleFiles, samplePullMetadata, sampleWebhook, SAMPLE_OWNER, SAMPLE_PULL, SAMPLE_REPO, SAMPLE_SHA } from './demo/sample.js';
import type { GithubClient } from './github/types.js';
import { createLogger } from './logger.js';
import { reviewPullRequest } from './review/service.js';

const root = process.cwd();
const fixturePull = path.join(root, 'examples', 'github', SAMPLE_OWNER, SAMPLE_REPO, 'pulls');
mkdirSync(path.join(fixturePull, String(SAMPLE_PULL)), { recursive: true });

const githubFiles = sampleFiles().map((file) => ({
  filename: file.filename,
  status: file.status,
  additions: file.additions,
  deletions: file.deletions,
  patch: file.patch,
  ...(file.previousFilename ? { previous_filename: file.previousFilename } : {}),
}));

writeFileSync(path.join(fixturePull, `${SAMPLE_PULL}.json`), `${JSON.stringify(samplePullMetadata, null, 2)}\n`);
writeFileSync(path.join(fixturePull, String(SAMPLE_PULL), 'files.json'), `${JSON.stringify(githubFiles, null, 2)}\n`);
writeFileSync(path.join(root, 'examples', 'webhook-payload.json'), `${JSON.stringify(sampleWebhook, null, 2)}\n`);
writeFileSync(
  path.join(root, 'examples', 'pull-request.json'),
  `${JSON.stringify({ repository: `${SAMPLE_OWNER}/${SAMPLE_REPO}`, pullRequest: SAMPLE_PULL, headSha: SAMPLE_SHA, files: githubFiles }, null, 2)}\n`,
);

const config = loadConfig({
  ...process.env,
  WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || 'demo-secret',
  GITHUB_MODE: 'fixture',
  AI_REVIEW_ENABLED: 'false',
  POST_PR_COMMENTS: 'false',
});

const github: GithubClient = {
  async getPullRequest() {
    return {
      number: SAMPLE_PULL,
      title: samplePullMetadata.title,
      headSha: SAMPLE_SHA,
      baseRef: 'main',
      htmlUrl: samplePullMetadata.html_url,
    };
  },
  async listPullRequestFiles() {
    return { files: sampleFiles(), skippedEntries: 0, truncated: false };
  },
};

const report = await reviewPullRequest(
  { owner: SAMPLE_OWNER, repo: SAMPLE_REPO, pullNumber: SAMPLE_PULL },
  {
    config,
    github,
    ai: createOpenAiReviewer({
      baseUrl: config.aiBaseUrl,
      apiKey: '',
      model: config.aiModel,
      timeoutMs: config.aiTimeoutMs,
    }),
    logger: createLogger('error'),
  },
);

writeFileSync(path.join(root, 'examples', 'sample-report.json'), `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(
  `Wrote examples for ${report.repository}#${report.pullRequest} with ${report.summary.total} findings ` +
    `(critical ${report.summary.critical}, high ${report.summary.high}, medium ${report.summary.medium}, low ${report.summary.low}).\n`,
);
