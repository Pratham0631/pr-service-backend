import { z } from 'zod';

export const severitySchema = z.enum(['critical', 'high', 'medium', 'low', 'info']);
export const categorySchema = z.enum(['bug', 'security', 'secret', 'validation', 'test', 'quality']);
export const sourceSchema = z.enum(['static', 'ai']);

export const findingSchema = z.object({
  id: z.string().min(1).max(200),
  severity: severitySchema,
  category: categorySchema,
  ruleId: z.string().min(1).max(100),
  title: z.string().min(1).max(200),
  file: z.string().min(1).max(500),
  line: z.number().int().positive().nullable(),
  patchLine: z.number().int().positive().nullable(),
  evidence: z.string().min(1).max(500),
  explanation: z.string().min(1).max(2000),
  suggestedFix: z.string().min(1).max(1000),
  source: sourceSchema,
});

export const reportSchema = z.object({
  repository: z.string().min(1).max(300),
  pullRequest: z.number().int().positive(),
  headSha: z.string().min(1).max(100),
  analyzedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'invalid date'),
  summary: z.object({
    critical: z.number().int().nonnegative(),
    high: z.number().int().nonnegative(),
    medium: z.number().int().nonnegative(),
    low: z.number().int().nonnegative(),
    info: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  findings: z.array(findingSchema),
  filesAnalyzed: z.number().int().nonnegative(),
  filesSkipped: z.array(
    z.object({
      path: z.string().min(1).max(500),
      reason: z.string().min(1).max(200),
    }),
  ),
  limitations: z.array(z.string().min(1).max(500)),
  ai: z.object({
    enabled: z.boolean(),
    status: z.enum(['skipped', 'ok', 'unavailable', 'invalid', 'error']),
    findingCount: z.number().int().nonnegative(),
    droppedCount: z.number().int().nonnegative(),
  }),
  comments: z.object({
    enabled: z.boolean(),
    status: z.enum(['skipped', 'created', 'updated', 'error']),
    detail: z.string().max(300).optional(),
  }),
});

export type Severity = z.infer<typeof severitySchema>;
export type Category = z.infer<typeof categorySchema>;
export type Finding = z.infer<typeof findingSchema>;
export type Report = z.infer<typeof reportSchema>;
