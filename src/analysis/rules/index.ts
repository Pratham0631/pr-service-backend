import type { Rule } from '../types.js';
import { bugRules } from './bugs.js';
import { corsRules } from './cors.js';
import { qualityRules } from './quality.js';
import { secretRules } from './secrets.js';
import { securityRules } from './security.js';
import { testRules } from './tests.js';
import { validationRules } from './validation.js';

export function createDefaultRules(): Rule[] {
  return [
    ...secretRules(),
    ...securityRules(),
    ...corsRules(),
    ...bugRules(),
    ...validationRules(),
    ...testRules(),
    ...qualityRules(),
  ];
}

export function ruleCatalog(): Array<{ id: string; category: string; description: string; limitation: string }> {
  return createDefaultRules().map((rule) => ({
    id: rule.id,
    category: rule.category,
    description: rule.description,
    limitation: rule.limitation,
  }));
}
