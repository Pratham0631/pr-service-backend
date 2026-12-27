import { z } from 'zod';

export const SUPPORTED_PULL_REQUEST_ACTIONS = ['opened', 'synchronize', 'reopened', 'ready_for_review'] as const;

const eventSchema = z.object({
  action: z.string().min(1),
  pull_request: z.object({
    number: z.number().int().positive(),
    head: z
      .object({
        sha: z.string().optional(),
      })
      .optional(),
  }),
  repository: z.object({
    name: z.string().min(1),
    full_name: z.string().optional(),
    owner: z
      .object({
        login: z.string().min(1),
      })
      .optional(),
  }),
});

export interface PullRequestWebhook {
  action: string;
  owner: string;
  repo: string;
  pullNumber: number;
  headSha: string | null;
}

export type ParsedWebhook =
  | { ok: true; event: PullRequestWebhook }
  | { ok: false; reason: string };

function ownerFrom(repository: { name: string; full_name?: string | undefined; owner?: { login: string } | undefined }): string | null {
  if (repository.owner?.login && /^[A-Za-z0-9_.-]+$/.test(repository.owner.login)) {
    return repository.owner.login;
  }
  const fullName = repository.full_name;
  if (!fullName) return null;
  const [owner] = fullName.split('/');
  if (owner && /^[A-Za-z0-9_.-]+$/.test(owner)) return owner;
  return null;
}

export function parsePullRequestWebhook(payload: unknown): ParsedWebhook {
  const parsed = eventSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, reason: 'missing_pull_request_fields' };

  const owner = ownerFrom(parsed.data.repository);
  const repo = parsed.data.repository.name;
  if (!owner || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return { ok: false, reason: 'invalid_repository' };
  }

  return {
    ok: true,
    event: {
      action: parsed.data.action,
      owner,
      repo,
      pullNumber: parsed.data.pull_request.number,
      headSha: parsed.data.pull_request.head?.sha ?? null,
    },
  };
}
