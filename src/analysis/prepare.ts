import type { PullRequestFile } from '../github/types.js';
import { parseAddedLines } from './patch.js';
import { classify } from './paths.js';
import type { AnalyzedFile } from './types.js';

export interface PreparedFiles {
  files: AnalyzedFile[];
  skipped: { path: string; reason: string }[];
  limitations: string[];
}

function blank(file: PullRequestFile, skipReason: string | null): AnalyzedFile {
  return {
    filename: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    patch: null,
    addedLines: [],
    skipReason,
  };
}

export function prepareFiles(files: PullRequestFile[], options: { maxFiles: number; maxPatchChars: number }): PreparedFiles {
  const skipped: { path: string; reason: string }[] = [];
  const limitations: string[] = [];
  const selected = files.slice(0, options.maxFiles);

  if (files.length > options.maxFiles) {
    limitations.push(`Only the first ${options.maxFiles} changed files were analyzed.`);
    for (const extra of files.slice(options.maxFiles)) {
      skipped.push({ path: extra.filename, reason: 'file limit exceeded' });
    }
  }

  const prepared = selected.map((file) => {
    const kind = classify(file.filename);
    if (kind !== 'text') {
      const reason = `${kind} file`;
      skipped.push({ path: file.filename, reason });
      return blank(file, reason);
    }
    if (!file.patch) {
      skipped.push({ path: file.filename, reason: 'patch omitted' });
      return blank(file, 'patch omitted');
    }
    if (file.patch.length > options.maxPatchChars) {
      skipped.push({ path: file.filename, reason: 'patch too large' });
      return blank(file, 'patch too large');
    }
    return {
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch,
      addedLines: parseAddedLines(file.patch),
      skipReason: null,
    };
  });

  return { files: prepared, skipped, limitations };
}
