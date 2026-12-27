import type { PullRequestFile } from '../github/types.js';

export const SAMPLE_REPOSITORY = 'example-org/demo-repo';
export const SAMPLE_OWNER = 'example-org';
export const SAMPLE_REPO = 'demo-repo';
export const SAMPLE_PULL = 42;
export const SAMPLE_SHA = 'abc123def4567890abc123def4567890abc123de';
export const SAMPLE_SECRET = 'SUPERSECRETVALUE999';
export const SAMPLE_GITHUB_TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';

export function addedPatch(lines: string[]): string {
  return `@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}\n`;
}

export function sampleFiles(): PullRequestFile[] {
  const payments = [
    "import { db } from './db';",
    `const apiKey = "${SAMPLE_SECRET}";`,
    'export async function charge(req: { body: { email?: string; amount?: number } }) {',
    '  const email = req.body.email;',
    '  const amount = req.body.amount;',
    `  db.query("SELECT * FROM users WHERE email = '" + email + "'");`,
    '  return fetch("https://payments.example/charge", { headers: { Authorization: apiKey } });',
    '}',
  ];
  const auth = [
    `const token = "${SAMPLE_GITHUB_TOKEN}";`,
    'const key = "-----BEGIN OPENSSH PRIVATE KEY-----";',
    'export function signIn(input: string) {',
    '  if (input = "admin") {',
    '    return token;',
    '  }',
    '  return eval(input);',
    '}',
  ];
  const handler = [
    'export function readConfig(raw: string) {',
    '  try {',
    '    return JSON.parse(raw);',
    '  } catch (err) {',
    '  }',
    '  return { rejectUnauthorized: false };',
    '}',
  ];
  const legacy = [
    'function render(name) {',
    '  element.innerHTML = name;',
    '  console.log(name);',
    '  debugger;',
    '  if (name == "admin") return name;',
    '  return parseInt(name);',
    '}',
  ];
  const random = ['export const sessionToken = () => Math.random().toString(16);'];
  const python = ['import subprocess', `password = "py-${SAMPLE_SECRET}"`, 'subprocess.run(user_input, shell=True)'];
  const safe = [
    'export function parseName(input: { name?: string }) {',
    '  if (!input.name) {',
    '    throw new Error("name required");',
    '  }',
    '  return input.name;',
    '}',
  ];
  const safeTest = ["import { parseName } from './safe';", "test('parses', () => {", "  expect(parseName({ name: 'ada' })).toBe('ada');", '});'];
  const skipped = ["describe('billing', () => {", "  it.skip('charges the card', () => {", '    expect(true).toBe(true);', '  });', '});'];
  const emptyTest = ["test('compiles', () => {", '  setup();', '});'];

  return [
    file('src/payments.ts', payments),
    file('src/auth.ts', auth),
    file('src/handler.ts', handler),
    file('src/legacy.js', legacy),
    file('src/random.ts', random),
    file('config/settings.py', python),
    file('src/safe.ts', safe),
    file('src/safe.test.ts', safeTest),
    file('tests/billing.test.ts', skipped),
    file('tests/empty.test.ts', emptyTest),
    {
      filename: 'src/huge.ts',
      status: 'modified',
      additions: 4000,
      deletions: 0,
      patch: null,
      previousFilename: null,
    },
    {
      filename: 'assets/logo.png',
      status: 'added',
      additions: 0,
      deletions: 0,
      patch: null,
      previousFilename: null,
    },
  ];
}

function file(filename: string, lines: string[]): PullRequestFile {
  return {
    filename,
    status: 'added',
    additions: lines.length,
    deletions: 0,
    patch: addedPatch(lines),
    previousFilename: null,
  };
}

export const sampleWebhook = {
  action: 'opened',
  pull_request: {
    number: SAMPLE_PULL,
    head: { sha: SAMPLE_SHA },
    base: { ref: 'main' },
  },
  repository: {
    name: SAMPLE_REPO,
    full_name: SAMPLE_REPOSITORY,
    owner: { login: SAMPLE_OWNER },
  },
};

export const samplePullMetadata = {
  number: SAMPLE_PULL,
  title: 'Add billing shortcut',
  html_url: 'https://github.com/example-org/demo-repo/pull/42',
  head: { sha: SAMPLE_SHA },
  base: { ref: 'main' },
};
