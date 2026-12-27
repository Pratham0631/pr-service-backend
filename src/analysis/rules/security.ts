import type { Rule } from '../types.js';
import { lineRule } from './helpers.js';

function isDynamicSql(line: string): boolean {
  if (!/\b(SELECT|INSERT|UPDATE|DELETE|DROP)\b/i.test(line)) return false;
  return /\$\{|\+\s*\w+|f["']|\.format\s*\(|%s|%\s*\(/.test(line);
}

export function securityRules(): Rule[] {
  return [
    lineRule({
      id: 'security.eval',
      category: 'security',
      severity: 'high',
      title: 'Dynamic code execution',
      description: 'Flags eval, and Python exec, on added lines.',
      limitation: 'Indirect calls such as window["eval"] are not detected. Regex .exec is not treated as code execution.',
      explanation: 'Evaluating a string as code lets untrusted input run inside the process if that string is attacker controlled.',
      suggestedFix: 'Remove eval/exec and use a parser, allowlist, or explicit branch for the intended operation.',
      match: (line, file) => /\beval\s*\(/.test(line) || (file.filename.endsWith('.py') && /\bexec\s*\(/.test(line)),
    }),
    lineRule({
      id: 'security.function-constructor',
      category: 'security',
      severity: 'high',
      title: 'Function constructor',
      description: 'Flags new Function and direct Function() calls.',
      limitation: 'A function stored in another variable and invoked later is not detected.',
      explanation: 'The Function constructor compiles a string into executable code, similar to eval.',
      suggestedFix: 'Replace the Function constructor with ordinary functions or a restricted interpreter.',
      match: (line) => /\bnew\s+Function\b/.test(line) || /(^|[^.\w])Function\s*\(/.test(line),
    }),
    lineRule({
      id: 'security.command-injection',
      category: 'security',
      severity: 'high',
      title: 'Possible command injection',
      description: 'Flags shell execution and dynamic child-process commands.',
      limitation: 'A command built on an earlier line and passed as a variable is not tracked.',
      explanation: 'A shell or dynamic command string can execute attacker-controlled input.',
      suggestedFix: 'Pass argument arrays to the process API with shell disabled, and allowlist any external input.',
      match: (line) => {
        if (/shell\s*[:=]\s*true/i.test(line)) return true;
        if (/\b(exec|execSync)\s*\(/.test(line) && /[`$+]/.test(line) && /\$\{|\+/.test(line)) return true;
        if (/\bos\.system\s*\(/.test(line) && /(\$\{|\+|f["']|%|\.format\s*\()/.test(line)) return true;
        return false;
      },
    }),
    lineRule({
      id: 'security.sql-injection',
      category: 'security',
      severity: 'high',
      title: 'Possible SQL injection',
      description: 'Flags SQL strings built with concatenation, templates, f-strings, or formatting.',
      limitation: 'Static queries are ignored. Dynamic SQL built on an earlier line and passed as a variable is missed. Constant concatenation can still match.',
      explanation: 'The SQL text is assembled dynamically. If any part comes from a request, the query can be altered.',
      suggestedFix: 'Use parameterized queries or a query builder with bound parameters.',
      match: (line) => isDynamicSql(line),
    }),
    lineRule({
      id: 'security.tls-verification-disabled',
      category: 'security',
      severity: 'high',
      title: 'TLS verification disabled',
      description: 'Flags rejectUnauthorized: false, Python verify=False, and Go InsecureSkipVerify.',
      limitation: 'A helper that disables TLS under another name is not detected.',
      explanation: 'Disabling certificate checks allows a network attacker to impersonate the remote service.',
      suggestedFix: 'Keep certificate verification on and trust a private CA explicitly when one is required.',
      match: (line) => /rejectUnauthorized\s*:\s*false/.test(line) || /verify\s*=\s*False/.test(line) || /InsecureSkipVerify\s*:\s*true/.test(line),
    }),
    lineRule({
      id: 'security.dom-xss',
      category: 'security',
      severity: 'medium',
      title: 'HTML injection sink',
      description: 'Flags innerHTML assignment and document.write.',
      limitation: 'The rule does not know whether the value is already encoded.',
      explanation: 'Writing raw HTML from data can execute script in the page if the data includes markup.',
      suggestedFix: 'Use textContent or a sanitizer with an allowlist before inserting HTML.',
      match: (line) => /\.innerHTML\s*=(?!=)/.test(line) || /\bdocument\.write\s*\(/.test(line),
    }),
    lineRule({
      id: 'security.react-dangerous-html',
      category: 'security',
      severity: 'medium',
      title: 'Unsanitized React HTML',
      description: 'Flags dangerouslySetInnerHTML.',
      limitation: 'A sanitized value passed into this prop still matches.',
      explanation: 'dangerouslySetInnerHTML inserts raw HTML and is a common cross-site scripting sink.',
      suggestedFix: 'Render structured React nodes, or sanitize with a reviewed allowlist before using this prop.',
      match: (line) => /dangerouslySetInnerHTML/.test(line),
    }),
    lineRule({
      id: 'security.insecure-random',
      category: 'security',
      severity: 'medium',
      title: 'Insecure randomness for a secret',
      description: 'Flags Math.random or random.random on a line that mentions a token, password, secret, nonce, session, or key.',
      limitation: 'Randomness generated on one line and used as a secret later is missed.',
      explanation: 'Math.random and many default PRNGs are not suitable for secrets or session identifiers.',
      suggestedFix: 'Use a cryptographic generator such as crypto.randomBytes or secrets.token_urlsafe.',
      match: (line) => /(Math\.random\s*\(|random\.random\s*\()/.test(line) && /(token|password|secret|nonce|session|key)/i.test(line),
    }),
    lineRule({
      id: 'security.path-traversal',
      category: 'security',
      severity: 'high',
      title: 'Possible path traversal',
      description: 'Flags file reads whose path is concatenated or interpolated.',
      limitation: 'A path built on a previous line is not tracked, and safe path joins can still match.',
      explanation: 'A file API is called with a dynamic path, which can escape the intended directory.',
      suggestedFix: 'Resolve the path, confirm it stays under an allowlisted root, and reject user-supplied absolute paths.',
      match: (line) => /\b(readFile|readFileSync|createReadStream)\s*\(/.test(line) && /(\$\{|\+|req\.|request\.)/.test(line),
    }),
    lineRule({
      id: 'security.pickle',
      category: 'security',
      severity: 'high',
      title: 'Unsafe deserialization',
      description: 'Flags pickle.load and pickle.loads.',
      limitation: 'Other deserializers such as marshal or an unsafe YAML loader are separate rules or not covered.',
      explanation: 'Unpickling untrusted data can execute code during deserialization.',
      suggestedFix: 'Refuse pickle input from untrusted sources and use a schema-validated format such as JSON.',
      match: (line) => /\bpickle\.loads?\s*\(/.test(line),
    }),
    lineRule({
      id: 'security.yaml-unsafe-load',
      category: 'security',
      severity: 'medium',
      title: 'Unsafe YAML load',
      description: 'Flags yaml.load and yaml.unsafe_load when the line does not mention SafeLoader.',
      limitation: 'A safe loader configured on another line is not seen.',
      explanation: 'Unsafe YAML loaders can construct arbitrary objects from untrusted documents.',
      suggestedFix: 'Use yaml.safe_load or an explicit SafeLoader.',
      match: (line) => /\byaml\.(?:unsafe_load|load)\s*\(/.test(line) && !/SafeLoader|safe_load/.test(line),
    }),
  ];
}
