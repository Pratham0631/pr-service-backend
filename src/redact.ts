function maskValue(value: string): string {
  if (value.length <= 8) return '[REDACTED]';
  return `${value.slice(0, 4)}…[REDACTED]…${value.slice(-2)}`;
}

const HIGH_CONFIDENCE: RegExp[] = [
  /ghp_[A-Za-z0-9_]{20,}/g,
  /gho_[A-Za-z0-9_]{20,}/g,
  /ghu_[A-Za-z0-9_]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bASIA[0-9A-Z]{16}\b/g,
  /xox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

const GENERIC_QUOTED_ASSIGNMENT =
  /((?:^|[^A-Za-z0-9])(?:api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?token|password|passwd|secret|token)\s*[:=]\s*)(['"`])([^'"`\n]{8,})\2/gi;

const GENERIC_BARE_ASSIGNMENT =
  /((?:^|[^A-Za-z0-9])(?:api[_-]?key|access[_-]?key|client[_-]?secret|private[_-]?key|auth[_-]?token|password|passwd|secret|token)\s*[:=]\s*)([A-Za-z0-9_+/=-]{12,})/gi;

function isPlaceholderLike(value: string): boolean {
  if (/^(process\.env|os\.environ|import\.meta)/i.test(value)) return true;
  if (/^[A-Z][A-Z0-9_]*$/.test(value) && value.includes('_')) return true;
  return /(placeholder|changeme|replace[-_]?me|your[-_](?:api|key|token|secret))/i.test(value);
}

function applyHighConfidence(text: string, mask: (match: string) => string): string {
  let out = text;
  for (const pattern of HIGH_CONFIDENCE) {
    out = out.replace(pattern, (match) => mask(match));
  }
  return out;
}

/** Mask credential-shaped strings in logs and error messages. */
export function redactSecrets(text: string): string {
  return applyHighConfidence(text, () => '[REDACTED]').replace(/Bearer\s+[A-Za-z0-9._\-+/=]{8,}/gi, 'Bearer [REDACTED]');
}

/** Mask secrets inside finding text while keeping the surrounding code visible. */
export function maskEvidence(text: string): string {
  let out = applyHighConfidence(text, maskValue);
  out = out.replace(GENERIC_QUOTED_ASSIGNMENT, (_full, prefix: string, quote: string, value: string) => {
    if (isPlaceholderLike(value)) return _full;
    return `${prefix}${quote}${maskValue(value)}${quote}`;
  });
  out = out.replace(GENERIC_BARE_ASSIGNMENT, (_full, prefix: string, value: string) => {
    if (isPlaceholderLike(value)) return _full;
    return `${prefix}${maskValue(value)}`;
  });
  const trimmed = out.trim();
  if (/^[A-Za-z0-9+/=\s]{40,}$/.test(trimmed) && trimmed.length >= 40) {
    return maskValue(trimmed);
  }
  return out;
}

export function clip(text: string, max: number): string {
  const cleaned = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1)}…`;
}
