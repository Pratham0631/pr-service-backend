import { isScript, isTestFile } from '../paths.js';
import type { Rule } from '../types.js';
import { draft } from './helpers.js';

const REQUEST = /\breq(?:uest)?\.(body|query|params)\b/;
const VALIDATION = /\b(zod|joi|yup|valibot|validator|safeParse|schema\.parse|express-validator)\b|\bvalidate\s*\(|\bif\s*\(\s*!/i;

export function validationRules(): Rule[] {
  const rule: Rule = {
    id: 'validation.missing-request-validation',
    category: 'validation',
    description: 'Flags added request body, query, or params reads when the patch shows no validator or guard.',
    limitation:
      'Validation in an unchanged line, a middleware, or another file is invisible. A weak check such as if (!value) suppresses the finding.',
    check(file) {
      if (!isScript(file.filename) || isTestFile(file.filename) || !file.patch) return [];
      const hits = file.addedLines.filter((line) => REQUEST.test(line.text));
      const first = hits[0];
      if (!first) return [];
      if (VALIDATION.test(file.patch)) return [];
      return [
        draft({
          ruleId: 'validation.missing-request-validation',
          severity: 'medium',
          category: 'validation',
          title: 'Request data used without visible validation',
          file,
          line: first.line,
          patchLine: first.patchLine,
          evidence: first.text.trim(),
          explanation: 'The patch reads request data and does not show a schema parse, validator, or negative guard.',
          suggestedFix: 'Validate and narrow the payload with a schema before using it, and reject invalid input with a 4xx response.',
        }),
      ];
    },
  };
  return [rule];
}
