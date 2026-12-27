import type { Rule } from '../types.js';
import { draft } from './helpers.js';

export function corsRules(): Rule[] {
  const rule: Rule = {
    id: 'security.cors-wildcard-credentials',
    category: 'security',
    description: 'Flags a reflected or wildcard CORS origin added beside credentials: true.',
    limitation: 'The origin and credentials settings must both be added lines. Middleware split across files is missed.',
    check(file) {
      const origin = file.addedLines.find(
        (line) => /origin\s*:\s*['"]\*['"]/.test(line.text) || /Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*['"]/.test(line.text),
      );
      const credentials = file.addedLines.some(
        (line) => /credentials\s*:\s*true/.test(line.text) || /Access-Control-Allow-Credentials['"]?\s*[:=]\s*['"]?true/i.test(line.text),
      );
      if (!origin || !credentials) return [];
      return [
        draft({
          ruleId: 'security.cors-wildcard-credentials',
          severity: 'high',
          category: 'security',
          title: 'CORS allows credentials from any origin',
          file,
          line: origin.line,
          patchLine: origin.patchLine,
          evidence: origin.text.trim(),
          explanation: 'A wildcard origin combined with credentials lets any site make authenticated browser requests.',
          suggestedFix: 'Allowlist specific origins when credentials are enabled.',
        }),
      ];
    },
  };
  return [rule];
}
