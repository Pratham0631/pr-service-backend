import { hasRelatedTest, isProductionSource, isTestFile } from '../paths.js';
import type { Rule } from '../types.js';
import { draft } from './helpers.js';

const ACTIVE_TEST = /\b(it|test)\s*\(/;
const SKIPPED_TEST = /\b(it|test|describe)\s*\.\s*skip\s*\(|\bxit\s*\(|\bxtest\s*\(/;
const ASSERTION = /\b(expect|assert)\s*\(|\bshould\b|\bself\.assert/;

function reviewableStatus(status: string): boolean {
  return ['added', 'modified', 'renamed', 'copied', 'changed'].includes(status);
}

export function testRules(): Rule[] {
  const missing: Rule = {
    id: 'test.missing',
    category: 'test',
    description: 'Flags a changed production source file when no changed test file name matches its stem.',
    limitation:
      'Existing tests that already cover the change, and tests whose names do not contain the source stem, are not detected. This is a gap signal, not proof that behavior is untested.',
    check(file, context) {
      if (!reviewableStatus(file.status) || !isProductionSource(file.filename)) return [];
      if (hasRelatedTest(file.filename, context.filenames)) return [];
      return [
        draft({
          ruleId: 'test.missing',
          severity: 'medium',
          category: 'test',
          title: 'No related test change',
          file,
          line: null,
          evidence: `${file.filename} status=${file.status} additions=${file.additions}`,
          explanation: 'This production file changed and the pull request file list has no test file whose name matches it.',
          suggestedFix: 'Add or update a test that fails if the changed behavior regresses, and include that test in the pull request.',
        }),
      ];
    },
  };

  const skipped: Rule = {
    id: 'test.skipped-only',
    category: 'test',
    description: 'Flags a changed test file whose added tests are only skipped.',
    limitation: 'An active test in an unchanged part of the file is not seen, so a file that only adds a skip can still be a false positive.',
    check(file) {
      if (!isTestFile(file.filename) || file.addedLines.length === 0) return [];
      const skippedLines = file.addedLines.filter((line) => SKIPPED_TEST.test(line.text));
      const active = file.addedLines.some((line) => ACTIVE_TEST.test(line.text) && !SKIPPED_TEST.test(line.text));
      const first = skippedLines[0];
      if (!first || active) return [];
      return [
        draft({
          ruleId: 'test.skipped-only',
          severity: 'medium',
          category: 'test',
          title: 'Only skipped tests were added',
          file,
          line: first.line,
          patchLine: first.patchLine,
          evidence: first.text.trim(),
          explanation: 'The added tests are skipped, so this change does not exercise the new behavior in CI.',
          suggestedFix: 'Replace the skip with a running test, or remove the skip before merging.',
        }),
      ];
    },
  };

  const noAssertion: Rule = {
    id: 'test.no-assertion',
    category: 'test',
    description: 'Flags a changed test file that adds a test and no assertion.',
    limitation: 'Assertion helpers with other names are missed. A skipped-only file is reported by the skip rule instead.',
    check(file) {
      if (!isTestFile(file.filename) || file.addedLines.length === 0) return [];
      const hasSkipOnly =
        file.addedLines.some((line) => SKIPPED_TEST.test(line.text)) &&
        !file.addedLines.some((line) => ACTIVE_TEST.test(line.text) && !SKIPPED_TEST.test(line.text));
      if (hasSkipOnly) return [];
      const testLine = file.addedLines.find((line) => ACTIVE_TEST.test(line.text) || /\bdef\s+test_/.test(line.text));
      const hasAssertion = file.addedLines.some((line) => ASSERTION.test(line.text));
      if (!testLine || hasAssertion) return [];
      return [
        draft({
          ruleId: 'test.no-assertion',
          severity: 'low',
          category: 'test',
          title: 'Test without an assertion',
          file,
          line: testLine.line,
          patchLine: testLine.patchLine,
          evidence: testLine.text.trim(),
          explanation: 'The added test does not show an assertion, so it can pass without checking behavior.',
          suggestedFix: 'Assert the expected value, error, or side effect.',
        }),
      ];
    },
  };

  return [missing, skipped, noAssertion];
}
