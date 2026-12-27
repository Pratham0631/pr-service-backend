import type { AnalyzedFile, FindingDraft } from '../analysis/types.js';
import { categorySchema, severitySchema } from '../report/schema.js';
import { clip } from '../redact.js';

export interface SanitizedAi {
  findings: FindingDraft[];
  dropped: number;
  invalid: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function extractList(raw: unknown): unknown[] | null {
  let value = raw;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    try {
      value = JSON.parse(cleaned) as unknown;
    } catch {
      return null;
    }
  }
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (!record || !Array.isArray(record.findings)) return null;
  return record.findings;
}

/**
 * Keep an AI finding only when its evidence is copied from an added line in that file's patch.
 * The model-supplied line is replaced with the added line that contains the quote.
 */
export function sanitizeAiFindings(raw: unknown, files: AnalyzedFile[]): SanitizedAi {
  const list = extractList(raw);
  if (!list) return { findings: [], dropped: 0, invalid: true };

  const findings: FindingDraft[] = [];
  let dropped = 0;

  for (const item of list) {
    if (findings.length >= 20) {
      dropped += 1;
      continue;
    }
    const record = asRecord(item);
    if (!record) {
      dropped += 1;
      continue;
    }
    const severity = severitySchema.safeParse(record.severity);
    const category = categorySchema.safeParse(record.category);
    const fileName = typeof record.file === 'string' ? record.file : '';
    const evidence = typeof record.evidence === 'string' ? record.evidence.trim() : '';
    const title = typeof record.title === 'string' ? record.title : '';
    const explanation = typeof record.explanation === 'string' ? record.explanation : '';
    const suggestedFix = typeof record.suggestedFix === 'string' ? record.suggestedFix : '';
    if (!severity.success || !category.success || !fileName || evidence.length < 6 || !title) {
      dropped += 1;
      continue;
    }
    const file = files.find((candidate) => candidate.filename === fileName);
    const added = file?.addedLines.find((line) => line.text.includes(evidence));
    if (!file?.patch || !added) {
      dropped += 1;
      continue;
    }
    findings.push({
      source: 'ai',
      ruleId: 'ai.review',
      severity: severity.data,
      category: category.data,
      title: clip(title, 200),
      file: file.filename,
      line: added.line,
      patchLine: added.patchLine,
      evidence: clip(added.text, 500),
      explanation: clip(explanation || 'The model reported this issue and quoted the diff.', 2000),
      suggestedFix: clip(suggestedFix || 'Inspect the quoted line and apply a targeted fix.', 1000),
    });
  }

  return { findings, dropped, invalid: false };
}
