import express, { type ErrorRequestHandler, type Express } from 'express';
import { ruleCatalog } from './analysis/rules/index.js';
import type { AiReviewer } from './ai/types.js';
import type { AppConfig } from './config.js';
import type { GithubClient } from './github/types.js';
import type { Logger } from './logger.js';
import { createWebhookHandler, type WebhookDeps } from './webhook/handler.js';

export interface AppDeps extends WebhookDeps {
  config: AppConfig;
  github: GithubClient;
  ai: AiReviewer;
  logger: Logger;
}

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (res.headersSent) return;
  const type = typeof error === 'object' && error && 'type' in error ? String(error.type) : '';
  if (type === 'entity.too.large') {
    res.status(413).json({ error: 'payload_too_large' });
    return;
  }
  res.status(500).json({ error: 'internal_error' });
};

export function createApp(deps: AppDeps): Express {
  const app = express();
  const webhook = createWebhookHandler(deps);
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });
  app.get('/rules', (_req, res) => {
    res.status(200).json({ rules: ruleCatalog() });
  });
  app.post(
    '/webhook',
    express.raw({ type: () => true, limit: deps.config.maxBodyBytes }),
    (req, res, next) => {
      void webhook(req, res).catch(next);
    },
  );
  app.use(errorHandler);
  return app;
}
