import type { AnalyzedFile } from '../analysis/types.js';

export interface AiReviewInput {
  repository: string;
  pullRequest: number;
  files: Array<{
    filename: string;
    addedLines: Array<{ line: number; text: string }>;
  }>;
}

export interface AiReviewer {
  review(input: AiReviewInput): Promise<unknown>;
}

export class AiProviderError extends Error {
  readonly kind: 'unavailable' | 'invalid' | 'error';

  constructor(kind: 'unavailable' | 'invalid' | 'error', message: string) {
    super(message);
    this.name = 'AiProviderError';
    this.kind = kind;
  }
}

export function buildAiInput(repository: string, pullRequest: number, files: AnalyzedFile[]): AiReviewInput {
  const selected = [];
  let lines = 0;
  for (const file of files) {
    if (!file.patch || file.addedLines.length === 0 || selected.length >= 20 || lines >= 150) continue;
    const addedLines = [];
    for (const line of file.addedLines) {
      if (lines >= 150) break;
      addedLines.push({ line: line.line, text: line.text.slice(0, 240) });
      lines += 1;
    }
    if (addedLines.length > 0) selected.push({ filename: file.filename, addedLines });
  }
  return { repository, pullRequest, files: selected };
}
