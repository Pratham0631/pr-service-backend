import type { Request, Response } from 'express';
import type { AiReviewer } from '../ai/types.js';
import type { AppConfig } from '../config.js';
import { GithubApiError } from '../github/errors.js';
import type { GithubClient } from '../github/types.js';
import type { Logger } from '../logger.js';
import { redactSecrets } from '../redact.js';
import { reviewPullRequest } from '../review/service.js';
import { SUPPORTED_PULL_REQUEST_ACTIONS, parsePullRequestWebhook } from './parse.js';
import { verifyGithubSignature } from './verify.js';

export interface WebhookDeps {
  config: AppConfig;
  github: GithubClient;
  ai: AiReviewer;
  logger: Logger;
}

const supported = new Set<string>(SUPPORTED_PULL_REQUEST_ACTIONS);

export function createWebhookHandler(deps: WebhookDeps) {
  const completed = new Map<string, true>();

  return async (req: Request, res: Response): Promise<void> => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
    const signature = req.header('x-hub-signature-256');
    if (!verifyGithubSignature(raw, signature, deps.config.webhookSecret)) {
      res.status(401).json({ error: 'invalid_signature' });
      return;
    }

    const eventName = req.header('x-github-event') ?? '';
    const delivery = req.header('x-github-delivery') ?? '';
    if (eventName === 'ping') {
      res.status(200).json({ ok: true, event: 'ping' });
      return;
    }
    if (eventName !== 'pull_request') {
      res.status(200).json({ ignored: true, reason: 'unsupported_event' });
      return;
    }
    if (delivery && completed.has(delivery)) {
      res.status(200).json({ duplicate: true });
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString('utf8')) as unknown;
    } catch {
      res.status(400).json({ error: 'malformed_json' });
      return;
    }

    const parsed = parsePullRequestWebhook(payload);
    if (!parsed.ok) {
      res.status(400).json({ error: 'malformed_event', reason: parsed.reason });
      return;
    }
    if (!supported.has(parsed.event.action)) {
      res.status(200).json({ ignored: true, reason: 'unsupported_action', action: parsed.event.action });
      return;
    }

    try {
      const report = await reviewPullRequest(
        { owner: parsed.event.owner, repo: parsed.event.repo, pullNumber: parsed.event.pullNumber },
        deps,
      );
      if (delivery) {
        completed.set(delivery, true);
        if (completed.size > 1000) {
          const oldest = completed.keys().next().value;
          if (oldest) completed.delete(oldest);
        }
      }
      deps.logger.info('reviewed pull request', {
        repository: `${parsed.event.owner}/${parsed.event.repo}`,
        pullRequest: parsed.event.pullNumber,
        findings: report.summary.total,
      });
      res.status(200).json({ report });
    } catch (error) {
      if (error instanceof GithubApiError) {
        deps.logger.warn('GitHub API error', { statusCode: error.statusCode, detail: redactSecrets(error.message) });
        res.status(502).json({ error: 'github_api_error', rateLimited: error.rateLimited });
        return;
      }
      deps.logger.error('review failed', {
        detail: redactSecrets(error instanceof Error ? error.message : 'unknown'),
      });
      res.status(500).json({ error: 'internal_error' });
    }
  };
}
