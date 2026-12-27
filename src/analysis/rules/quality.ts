import { isCommentLine, isProductionSource, isTestFile } from '../paths.js';
import type { Rule } from '../types.js';
import { lineRule } from './helpers.js';

function riskyLooseEquality(line: string): boolean {
  const withoutNull = line.replace(/[=!]=+\s*(?:null|undefined)\b/g, '');
  return /(?:^|[^!<>=])==(?!=)/.test(withoutNull) || /(?:^|[^!<>=])!=(?!=)/.test(withoutNull);
}

export function qualityRules(): Rule[] {
  return [
    lineRule({
      id: 'quality.debugger',
      category: 'quality',
      severity: 'low',
      title: 'Debugger statement',
      description: 'Flags debugger statements in added lines.',
      limitation: 'A debugger invoked through a binding is not detected.',
      explanation: 'A debugger statement left in the change will pause execution if a debugger is attached.',
      suggestedFix: 'Remove the debugger statement before merging.',
      match: (line) => !isCommentLine(line) && /\bdebugger\b/.test(line),
    }),
    lineRule({
      id: 'quality.console-log',
      category: 'quality',
      severity: 'low',
      title: 'console.log in production code',
      description: 'Flags console.log added to non-test source.',
      limitation: 'console.error and structured loggers are not flagged. A logging wrapper that calls console.log is missed.',
      explanation: 'console.log often leaks operational data and is noisy in production.',
      suggestedFix: 'Use the application logger and avoid logging secrets or full request bodies.',
      applies: (filename) => isProductionSource(filename) && !isTestFile(filename),
      match: (line) => !isCommentLine(line) && /\bconsole\.log\s*\(/.test(line),
    }),
    lineRule({
      id: 'quality.loose-equality',
      category: 'quality',
      severity: 'low',
      title: 'Loose equality',
      description: 'Flags == and != except comparisons with null or undefined.',
      limitation: 'Some teams allow loose equality intentionally. Null checks are excluded because they are a common idiom.',
      explanation: 'Loose equality coerces types and can hide a bad comparison.',
      suggestedFix: 'Use === and !== unless the coercion is deliberate and tested.',
      applies: (filename) => !isTestFile(filename),
      match: (line) => !isCommentLine(line) && riskyLooseEquality(line),
    }),
  ];
}
