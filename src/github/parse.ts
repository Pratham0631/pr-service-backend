import { z } from 'zod';
import { GithubApiError } from './errors.js';
import type { IssueComment, PullRequestFile, PullRequestMetadata } from './types.js';

const pullSchema = z.object({
  number: z.number().int().positive(),
  title: z.string().optional().default(''),
  html_url: z.string().optional().default(''),
  head: z.object({
    sha: z.string().min(1),
  }),
  base: z
    .object({
      ref: z.string().optional().default(''),
    })
    .optional(),
});

const fileSchema = z.object({
  filename: z.string().min(1).max(500),
  status: z.string().min(1).max(40).optional().default('modified'),
  additions: z.number().int().nonnegative().optional().default(0),
  deletions: z.number().int().nonnegative().optional().default(0),
  patch: z.string().nullable().optional(),
  previous_filename: z.string().min(1).max(500).nullable().optional(),
});

const commentSchema = z.object({
  id: z.number().int().positive(),
  body: z.string().optional().default(''),
});

function hasUnsafePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, '/');
  return (
    normalized.startsWith('/') ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.split('/').includes('..')
  );
}

/** Extract the rel="next" URL from a GitHub Link header. Optionally enforce same-origin to avoid token leaks. */
export function nextLink(header: string | null, expectedOrigin?: string): string | null {
  if (!header) return null;
  for (const part of header.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    const url = match?.[1];
    if (!url) continue;
    if (!expectedOrigin) return url;
    try {
      const parsed = new URL(url);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin === expectedOrigin) {
        return url;
      }
      return null;
    } catch {
      return null;
    }
  }
  return null;
}

export function assertRepoSegment(value: string, label: string): void {
  if (!/^[A-Za-z0-9_.-]+$/.test(value) || value === '.' || value === '..') {
    throw new GithubApiError(400, `Invalid GitHub ${label}`);
  }
}

export function parsePullRequest(payload: unknown): PullRequestMetadata {
  const parsed = pullSchema.safeParse(payload);
  if (!parsed.success) {
    throw new GithubApiError(502, 'GitHub pull request payload was malformed');
  }
  return {
    number: parsed.data.number,
    title: parsed.data.title,
    headSha: parsed.data.head.sha,
    baseRef: parsed.data.base?.ref ?? '',
    htmlUrl: parsed.data.html_url,
  };
}

export function parsePullRequestFiles(payload: unknown): { files: PullRequestFile[]; skippedEntries: number } {
  if (!Array.isArray(payload)) {
    throw new GithubApiError(502, 'GitHub changed-file payload was malformed');
  }

  const files: PullRequestFile[] = [];
  let skippedEntries = 0;
  for (const entry of payload) {
    const parsed = fileSchema.safeParse(entry);
    if (!parsed.success || hasUnsafePath(parsed.data.filename)) {
      skippedEntries += 1;
      continue;
    }
    const previousFilename =
      parsed.data.previous_filename && !hasUnsafePath(parsed.data.previous_filename)
        ? parsed.data.previous_filename
        : null;
    files.push({
      filename: parsed.data.filename,
      status: parsed.data.status,
      additions: parsed.data.additions,
      deletions: parsed.data.deletions,
      patch: parsed.data.patch ?? null,
      previousFilename,
    });
  }
  return { files, skippedEntries };
}

export function parseIssueComments(payload: unknown): IssueComment[] {
  if (!Array.isArray(payload)) {
    throw new GithubApiError(502, 'GitHub comment payload was malformed');
  }
  const comments: IssueComment[] = [];
  for (const entry of payload) {
    const parsed = commentSchema.safeParse(entry);
    if (parsed.success) comments.push({ id: parsed.data.id, body: parsed.data.body });
  }
  return comments;
}
