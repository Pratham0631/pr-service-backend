import { describe, expect, it } from 'vitest';
import { parseAddedLines } from '../src/analysis/patch.js';

describe('patch parsing', () => {
  it('numbers added lines from the new-file side of each hunk', () => {
    const patch = ['@@ -10,3 +10,4 @@ function signIn', ' export function signIn(input: string) {', '-  return input;', '+  return eval(input);', ' }'].join('\n');
    expect(parseAddedLines(patch)).toEqual([{ line: 11, text: '  return eval(input);', patchLine: 4 }]);
  });

  it('ignores deletions and no-newline markers', () => {
    const patch = ['@@ -1,2 +1,1 @@', '-removed', ' context', '\\ No newline at end of file'].join('\n');
    expect(parseAddedLines(patch)).toEqual([]);
  });
});
