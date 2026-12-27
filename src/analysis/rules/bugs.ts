import type { Rule } from '../types.js';
import { draft } from './helpers.js';

function stripStringLiterals(text: string): string {
  return text.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '""');
}

function hasAssignment(condition: string): boolean {
  return /(?:^|[^!<>=])=(?!=)/.test(stripStringLiterals(condition));
}

export function bugRules(): Rule[] {
  const emptyCatch: Rule = {
    id: 'bug.empty-catch',
    category: 'bug',
    description: 'Flags empty catch or except blocks in added lines.',
    limitation: 'A comment-only handler is treated as empty. Logging on a later unchanged line is not seen.',
    check(file) {
      const findings = [];
      for (let index = 0; index < file.addedLines.length; index += 1) {
        const line = file.addedLines[index];
        if (!line) continue;
        const single = /catch\s*(\([^)]*\))?\s*\{\s*\}/.test(line.text) || /except\b[^:]*:\s*pass\b/.test(line.text);
        const opener = /catch\s*(\([^)]*\))?\s*\{\s*$/.test(line.text) || /except\b[^:]*:\s*$/.test(line.text);
        const next = file.addedLines[index + 1];
        const closed =
          opener &&
          next !== undefined &&
          next.line - line.line <= 2 &&
          /^\s*(?:\}\s*|\bpass\b\s*)$/.test(next.text);
        if (!single && !closed) continue;
        findings.push(
          draft({
            ruleId: 'bug.empty-catch',
            severity: 'medium',
            category: 'bug',
            title: 'Empty error handler',
            file,
            line: line.line,
            patchLine: line.patchLine,
            evidence: line.text.trim(),
            explanation: 'Errors are swallowed, so failures can continue as if the operation succeeded.',
            suggestedFix: 'Handle the error, add context, and rethrow or return a failure the caller can see.',
          }),
        );
      }
      return findings;
    },
  };

  const assignment: Rule = {
    id: 'bug.assignment-in-condition',
    category: 'bug',
    description: 'Flags a single equals assignment inside an if condition.',
    limitation: 'Assignments nested past the first closing parenthesis are missed. Intentional assignments still match.',
    check(file) {
      const findings = [];
      for (const line of file.addedLines) {
        const match = line.text.match(/\bif\s*\(([^)]*)\)/);
        const condition = match?.[1];
        if (!condition || !hasAssignment(condition)) continue;
        findings.push(
          draft({
            ruleId: 'bug.assignment-in-condition',
            severity: 'high',
            category: 'bug',
            title: 'Assignment inside condition',
            file,
            line: line.line,
            patchLine: line.patchLine,
            evidence: line.text.trim(),
            explanation: 'The condition assigns a value instead of comparing one, so the branch depends on the assigned result.',
            suggestedFix: 'Use === or == for the comparison, or move the assignment outside the condition.',
          }),
        );
      }
      return findings;
    },
  };

  const parseIntRule: Rule = {
    id: 'bug.parseint-radix',
    category: 'bug',
    description: 'Flags parseInt calls that omit the radix.',
    limitation: 'Number.parseInt is detected. A radix stored in a variable and passed as the second argument is accepted.',
    check(file) {
      return file.addedLines
        .filter((line) => /\bparseInt\s*\(\s*[^,)]+\s*\)/.test(line.text))
        .map((line) =>
          draft({
            ruleId: 'bug.parseint-radix',
            severity: 'low',
            category: 'bug',
            title: 'parseInt without radix',
            file,
            line: line.line,
            patchLine: line.patchLine,
            evidence: line.text.trim(),
            explanation: 'parseInt without an explicit radix can interpret leading zeros and ambiguous input differently than the author expects.',
            suggestedFix: 'Pass radix 10, or use Number() when decimal conversion is intended.',
          }),
        );
    },
  };

  const jsonParse: Rule = {
    id: 'bug.unguarded-json-parse',
    category: 'bug',
    description: 'Flags JSON.parse in a patch that contains no try.',
    limitation: 'A try on an unchanged line, or in the caller, can still trigger a false positive. A try block elsewhere in the patch suppresses the rule.',
    check(file) {
      if (!file.patch || /\btry\s*\{/.test(file.patch)) return [];
      const line = file.addedLines.find((item) => /\bJSON\.parse\s*\(/.test(item.text));
      if (!line) return [];
      return [
        draft({
          ruleId: 'bug.unguarded-json-parse',
          severity: 'medium',
          category: 'bug',
          title: 'JSON.parse without a nearby try',
          file,
          line: line.line,
          patchLine: line.patchLine,
          evidence: line.text.trim(),
          explanation: 'Invalid JSON throws and can fail the request path that added this call.',
          suggestedFix: 'Catch JSON.parse errors and return a validation failure for malformed input.',
        }),
      ];
    },
  };

  return [emptyCatch, assignment, parseIntRule, jsonParse];
}
