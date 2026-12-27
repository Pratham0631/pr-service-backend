import type { AppConfig } from '../config.js';
import { createFixtureGithubClient } from './fixture-client.js';
import { createHttpGithubClient } from './http-client.js';
import type { GithubClient } from './types.js';

export function createGithubClient(config: AppConfig): GithubClient {
  if (config.githubMode === 'fixture') {
    return createFixtureGithubClient(config.githubFixtureRoot);
  }
  return createHttpGithubClient({
    baseUrl: config.githubApiBaseUrl,
    token: config.githubToken,
    timeoutMs: config.githubTimeoutMs,
    maxPages: config.maxPages,
  });
}
