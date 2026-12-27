import type { AppConfig } from '../src/config.js';
import { addedPatch } from '../src/demo/sample.js';
import type { PullRequestFile } from '../src/github/types.js';
import type { Logger } from '../src/logger.js';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 3000,
    logLevel: 'error',
    webhookSecret: 'test-secret',
    githubToken: '',
    githubApiBaseUrl: 'https://api.github.com',
    githubTimeoutMs: 1000,
    githubMode: 'live',
    githubFixtureRoot: 'examples/github',
    maxBodyBytes: 1_048_576,
    maxFiles: 100,
    maxPatchChars: 200_000,
    maxPages: 10,
    maxFindings: 200,
    aiEnabled: false,
    aiBaseUrl: 'https://api.openai.com/v1',
    aiApiKey: '',
    aiModel: 'gpt-4o-mini',
    aiTimeoutMs: 1000,
    postPrComments: false,
    ...overrides,
  };
}

export function file(filename: string, lines: string[], extras: Partial<PullRequestFile> = {}): PullRequestFile {
  return {
    filename,
    status: 'added',
    additions: lines.length,
    deletions: 0,
    patch: addedPatch(lines),
    previousFilename: null,
    ...extras,
  };
}

export function captureLogger(): { logger: Logger; lines: string[] } {
  const lines: string[] = [];
  const write = (line: string) => lines.push(line);
  return {
    lines,
    logger: {
      debug: (message) => write(message),
      info: (message) => write(message),
      warn: (message) => write(message),
      error: (message) => write(message),
    },
  };
}
