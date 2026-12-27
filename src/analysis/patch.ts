import type { AddedLine } from './types.js';

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Map added diff lines to new-file line numbers. Context and deletions advance the cursor correctly. */
export function parseAddedLines(patch: string): AddedLine[] {
  const rows = patch.split(/\r?\n/);
  const added: AddedLine[] = [];
  let newLine = 0;
  let inHunk = false;

  for (let index = 0; index < rows.length; index += 1) {
    const raw = rows[index] ?? '';
    const hunk = raw.match(HUNK);
    const start = hunk?.[1];
    if (start) {
      newLine = Number(start);
      inHunk = true;
      continue;
    }
    if (!inHunk || raw.startsWith('\\')) continue;
    if (raw.startsWith('+')) {
      added.push({ line: newLine, text: raw.slice(1), patchLine: index + 1 });
      newLine += 1;
      continue;
    }
    if (raw.startsWith('-')) continue;
    newLine += 1;
  }

  return added;
}
