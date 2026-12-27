import { isCommentLine } from '../paths.js';
import type { Rule } from '../types.js';
import { lineRule } from './helpers.js';

interface SecretSpec {
  id: string;
  title: string;
  description: string;
  limitation: string;
  pattern: RegExp;
  severity?: 'critical' | 'high';
}

const SPECS: SecretSpec[] = [
  {
    id: 'secret.aws-access-key',
    title: 'Possible AWS access key',
    description: 'Flags AKIA and ASIA access key IDs in added lines.',
    limitation: 'The 16-character suffix is not checked against AWS. Example keys that match the shape are reported.',
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
  },
  {
    id: 'secret.private-key',
    title: 'Private key material',
    description: 'Flags PEM private-key headers in added lines.',
    limitation: 'A key body pasted without its header is not detected by this rule.',
    pattern: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/,
  },
  {
    id: 'secret.github-token',
    title: 'Possible GitHub token',
    description: 'Flags ghp_, gho_, ghu_, and github_pat_ tokens.',
    limitation: 'The token is not sent to GitHub for verification, so revoked or synthetic values still match.',
    pattern: /\b(?:ghp_|gho_|ghu_|github_pat_)[A-Za-z0-9_]{20,}\b/,
  },
  {
    id: 'secret.slack-token',
    title: 'Possible Slack token',
    description: 'Flags Slack bot, app, and user token prefixes.',
    limitation: 'Other Slack credential formats are not covered.',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  },
  {
    id: 'secret.jwt',
    title: 'Hardcoded JWT',
    description: 'Flags three-segment JWTs embedded in added lines.',
    limitation: 'Strings that merely look like JWTs are reported. Short or encrypted tokens with a different shape are missed.',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
  },
];

const GENERIC =
  /(?:^|[^A-Za-z0-9])(?:api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?token|password|passwd|secret|token)\s*[:=]\s*(?:(['"`])([^'"`\n]{8,})\1|([A-Za-z0-9_+/=-]{12,}))/i;

export function isBenignSecretValue(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 8) return true;
  if (/^(true|false|null|none|undefined|changeme|password|secret|token|example|dummy|fake|sample|redacted|placeholder|todo|test|testing|xxx+|your[-_a-z0-9]*)$/i.test(trimmed)) {
    return true;
  }
  if (/(placeholder|changeme|replace[-_]?me|your[-_](?:api|key|token|secret)|process\.env|os\.environ|import\.meta|\$\{|<[^>]+>)/i.test(trimmed)) {
    return true;
  }
  if (/^[A-Z][A-Z0-9_]*$/.test(trimmed) && trimmed.includes('_')) return true;
  if (/^[*xX_\-]+$/.test(trimmed)) return true;
  return false;
}

function highConfidence(line: string): boolean {
  return SPECS.some((spec) => spec.pattern.test(line));
}

export function secretRules(): Rule[] {
  const rules = SPECS.map((spec) =>
    lineRule({
      id: spec.id,
      category: 'secret',
      severity: spec.severity ?? 'critical',
      title: spec.title,
      description: spec.description,
      limitation: spec.limitation,
      explanation: `${spec.title} appears in the added line. The value was masked in this report.`,
      suggestedFix: 'Remove the credential from source, rotate it, and load it from a secret manager or environment variable.',
      match: (line) => spec.pattern.test(line),
    }),
  );

  rules.push(
    lineRule({
      id: 'secret.generic-assignment',
      category: 'secret',
      severity: 'high',
      title: 'Possible hardcoded secret',
      description: 'Flags assignments to password, token, api key, and similar names when the value looks like a literal secret.',
      limitation:
        'Benign placeholders and ALL_CAPS_IDENTIFIERS are ignored. Commented assignments are ignored. A secret stored under an unusual variable name is missed.',
      explanation: 'A sensitive-looking name is assigned a literal. The value was masked in this report.',
      suggestedFix: 'Read the value from the environment or a secret manager and keep placeholders out of committed code.',
      match: (line) => {
        if (isCommentLine(line) || line.length > 500 || highConfidence(line)) return false;
        const match = line.match(GENERIC);
        const quoted = match?.[2];
        const bare = match?.[3];
        const value = quoted ?? bare;
        if (!value) return false;
        return !isBenignSecretValue(value);
      },
    }),
  );

  return rules;
}
