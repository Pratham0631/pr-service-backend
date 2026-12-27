import type { PullRequestFile } from '../github/types.js';
import { prepareFiles } from './prepare.js';
import { createDefaultRules } from './rules/index.js';
import type { AnalyzedFile, AnalysisContext, FindingDraft, Rule } from './types.js';

export interface StaticAnalysis {
  analyzed: AnalyzedFile[];
  findings: FindingDraft[];
  filesSkipped: { path: string; reason: string }[];
  limitations: string[];
}

export function runStaticAnalysis(
  files: PullRequestFile[],
  options: { maxFiles: number; maxPatchChars: number; rules?: Rule[] },
): StaticAnalysis {
  const prepared = prepareFiles(files, options);
  const rules = options.rules ?? createDefaultRules();
  const context: AnalysisContext = { filenames: files.map((file) => file.filename) };
  const findings: FindingDraft[] = [];
  const limitations = [...prepared.limitations];
  const seen = new Set<string>();
  const failedRules = new Set<string>();

  for (const file of prepared.files) {
    for (const rule of rules) {
      if (failedRules.has(rule.id)) continue;
      try {
        for (const finding of rule.check(file, context)) {
          const key = `${finding.ruleId}|${finding.file}|${finding.line ?? ''}|${finding.evidence}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push(finding);
        }
      } catch {
        failedRules.add(rule.id);
        limitations.push(`Rule ${rule.id} failed on this pull request and was skipped.`);
      }
    }
  }

  return {
    analyzed: prepared.files,
    findings,
    filesSkipped: prepared.skipped,
    limitations,
  };
}
