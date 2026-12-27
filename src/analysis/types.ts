import type { Category, Severity } from '../report/schema.js';

export interface AddedLine {
  line: number;
  text: string;
  patchLine: number;
}

export interface AnalyzedFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string | null;
  addedLines: AddedLine[];
  skipReason: string | null;
}

export interface AnalysisContext {
  filenames: string[];
}

export interface FindingDraft {
  severity: Severity;
  category: Category;
  ruleId: string;
  title: string;
  file: string;
  line: number | null;
  patchLine: number | null;
  evidence: string;
  explanation: string;
  suggestedFix: string;
  source: 'static' | 'ai';
}

export interface Rule {
  id: string;
  category: Category;
  description: string;
  limitation: string;
  check(file: AnalyzedFile, context: AnalysisContext): FindingDraft[];
}
