const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'pdf',
  'zip',
  'gz',
  'wasm',
  'mp4',
  'woff',
  'woff2',
  'ttf',
  'eot',
  'exe',
  'dll',
  'so',
  'dylib',
  'bin',
]);

const LOCKFILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'cargo.lock', 'go.sum']);

export type FileKind = 'text' | 'binary' | 'lock' | 'generated';

export function normalizePath(filename: string): string {
  return filename.replace(/\\/g, '/');
}

export function isTestFile(filename: string): boolean {
  const normalized = normalizePath(filename);
  if (/(^|\/)(__tests__|tests|spec)\//i.test(normalized)) return true;
  return (
    /\.(test|spec)\.[cm]?[jt]sx?$/i.test(normalized) ||
    /_test\.go$/i.test(normalized) ||
    /(^|\/)test_.+\.py$/i.test(normalized) ||
    /_test\.py$/i.test(normalized)
  );
}

export function isProductionSource(filename: string): boolean {
  if (isTestFile(filename) || filename.endsWith('.d.ts')) return false;
  return /\.(tsx?|jsx?|mjs|cjs|py|go|java)$/i.test(filename);
}

export function classify(filename: string): FileKind {
  const normalized = normalizePath(filename);
  if (normalized.split('/').includes('..')) return 'generated';
  if (/^(?:node_modules|dist|coverage)\//.test(normalized) || normalized.includes('/node_modules/')) {
    return 'generated';
  }
  const base = normalized.split('/').pop() ?? normalized;
  if (LOCKFILES.has(base.toLowerCase())) return 'lock';
  if (/\.min\.(js|css)$/i.test(base) || base.endsWith('.map')) return 'generated';
  const extension = base.includes('.') ? (base.split('.').pop() ?? '').toLowerCase() : '';
  if (BINARY_EXTENSIONS.has(extension)) return 'binary';
  return 'text';
}

export function hasRelatedTest(filename: string, allFilenames: string[]): boolean {
  const base = normalizePath(filename).split('/').pop() ?? filename;
  const stem = base.replace(/\.(tsx?|jsx?|mjs|cjs|py|go|java)$/i, '');
  if (!stem) return false;
  const boundary = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(stem)}([^A-Za-z0-9]|$)`);
  return allFilenames.some((other) => {
    if (other === filename || !isTestFile(other)) return false;
    const otherBase = normalizePath(other).split('/').pop() ?? other;
    return boundary.test(otherBase);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isCommentLine(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('*') || trimmed.startsWith('/*');
}

export function isScript(filename: string): boolean {
  return /\.(tsx?|jsx?|mjs|cjs)$/i.test(filename);
}
