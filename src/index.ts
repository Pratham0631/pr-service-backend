import 'dotenv/config';
import { createOpenAiReviewer } from './ai/openai.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createGithubClient } from './github/create-client.js';
import { createLogger } from './logger.js';

const config = loadConfig();
const logger = createLogger(config.logLevel);
const app = createApp({
  config,
  github: createGithubClient(config),
  ai: createOpenAiReviewer({
    baseUrl: config.aiBaseUrl,
    apiKey: config.aiApiKey,
    model: config.aiModel,
    timeoutMs: config.aiTimeoutMs,
  }),
  logger,
});

const server = app.listen(config.port, () => {
  logger.info('pr-review-service listening', {
    port: config.port,
    githubMode: config.githubMode,
    aiEnabled: config.aiEnabled,
    commentsEnabled: config.postPrComments,
    tokenConfigured: config.githubToken.length > 0,
  });
});

function shutdown(): void {
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
