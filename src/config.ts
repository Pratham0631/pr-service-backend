import { z } from 'zod';

const logLevelSchema = z.enum(['debug', 'info', 'warn', 'error']);
const githubModeSchema = z.enum(['live', 'fixture']);

function emptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  return value;
}

function envBoolean(value: string | undefined, defaultValue: boolean): boolean {
  const normalized = emptyToUndefined(value);
  if (normalized === undefined) return defaultValue;
  return ['true', '1', 'yes', 'on'].includes(normalized.toLowerCase());
}

const configSchema = z.object({
  port: z.coerce.number().int().positive(),
  logLevel: logLevelSchema,
  webhookSecret: z.string().min(1),
  githubToken: z.string(),
  githubApiBaseUrl: z.string().url(),
  githubTimeoutMs: z.coerce.number().int().positive(),
  githubMode: githubModeSchema,
  githubFixtureRoot: z.string().min(1),
  maxBodyBytes: z.coerce.number().int().positive(),
  maxFiles: z.coerce.number().int().positive(),
  maxPatchChars: z.coerce.number().int().positive(),
  maxPages: z.coerce.number().int().positive(),
  maxFindings: z.coerce.number().int().positive(),
  aiEnabled: z.boolean(),
  aiBaseUrl: z.string().url(),
  aiApiKey: z.string(),
  aiModel: z.string().min(1),
  aiTimeoutMs: z.coerce.number().int().positive(),
  postPrComments: z.boolean(),
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse({
    port: emptyToUndefined(env.PORT) ?? '3000',
    logLevel: emptyToUndefined(env.LOG_LEVEL) ?? 'info',
    webhookSecret: emptyToUndefined(env.WEBHOOK_SECRET),
    githubToken: emptyToUndefined(env.GITHUB_TOKEN) ?? '',
    githubApiBaseUrl: emptyToUndefined(env.GITHUB_API_BASE_URL) ?? 'https://api.github.com',
    githubTimeoutMs: emptyToUndefined(env.GITHUB_TIMEOUT_MS) ?? '10000',
    githubMode: emptyToUndefined(env.GITHUB_MODE) ?? 'live',
    githubFixtureRoot: emptyToUndefined(env.GITHUB_FIXTURE_ROOT) ?? 'examples/github',
    maxBodyBytes: emptyToUndefined(env.MAX_BODY_BYTES) ?? '1048576',
    maxFiles: emptyToUndefined(env.MAX_FILES) ?? '100',
    maxPatchChars: emptyToUndefined(env.MAX_PATCH_CHARS) ?? '200000',
    maxPages: emptyToUndefined(env.MAX_PAGES) ?? '10',
    maxFindings: emptyToUndefined(env.MAX_FINDINGS) ?? '200',
    aiEnabled: envBoolean(env.AI_REVIEW_ENABLED, false),
    aiBaseUrl: emptyToUndefined(env.AI_BASE_URL) ?? 'https://api.openai.com/v1',
    aiApiKey: emptyToUndefined(env.AI_API_KEY) ?? '',
    aiModel: emptyToUndefined(env.AI_MODEL) ?? 'gpt-4o-mini',
    aiTimeoutMs: emptyToUndefined(env.AI_TIMEOUT_MS) ?? '20000',
    postPrComments: envBoolean(env.POST_PR_COMMENTS, false),
  });

  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'config'}: ${issue.code}`)
      .join('; ');
    throw new Error(`Invalid configuration: ${detail}`);
  }

  return parsed.data;
}
