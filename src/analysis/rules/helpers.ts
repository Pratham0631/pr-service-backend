import type { AnalyzedFile, FindingDraft, Rule } from '../types.js';
import type { Category, Severity } from '../../report/schema.js';

export function draft(input: {
  ruleId: string;
  severity: Severity;
  category: Category;
  title: string;
  file: AnalyzedFile;
  line: number | null;
  patchLine?: number | null;
  evidence: string;
  explanation: string;
  suggestedFix: string;
}): FindingDraft {
  return {
    source: 'static',
    ruleId: input.ruleId,
    severity: input.severity,
    category: input.category,
    title: input.title,
    file: input.file.filename,
    line: input.line && input.line > 0 ? input.line : null,
    patchLine: input.patchLine ?? null,
    evidence: input.evidence.slice(0, 500),
    explanation: input.explanation,
    suggestedFix: input.suggestedFix,
  };
}

export function lineRule(spec: {
  id: string;
  category: Category;
  severity: Severity;
  title: string;
  description: string;
  limitation: string;
  explanation: string;
  suggestedFix: string;
  applies?: (filename: string) => boolean;
  match: (line: string, file: AnalyzedFile) => boolean;
}): Rule {
  return {
    id: spec.id,
    category: spec.category,
    description: spec.description,
    limitation: spec.limitation,
    check(file) {
      if (file.addedLines.length === 0) return [];
      if (spec.applies && !spec.applies(file.filename)) return [];
      const findings: FindingDraft[] = [];
      for (const line of file.addedLines) {
        if (!spec.match(line.text, file)) continue;
        findings.push(
          draft({
            ruleId: spec.id,
            severity: spec.severity,
            category: spec.category,
            title: spec.title,
            file,
            line: line.line,
            patchLine: line.patchLine,
            evidence: line.text.trim().slice(0, 500),
            explanation: spec.explanation,
            suggestedFix: spec.suggestedFix,
          }),
        );
        if (findings.length >= 10) break;
      }
      return findings;
    },
  };
}
