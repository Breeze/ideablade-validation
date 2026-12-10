// Internal helpers for rule filters, shared by the service and the integrations. Not exported from the package.
import type { PropertyMetadata, ValidatorMetadata } from './metadata.js';
import type { RuleFilter, ValidationOptions } from './validation-service.js';

/** Runs every rule. */
export const allRules: RuleFilter = () => true;

/** The options' rule filter: `ruleFilter`, else the deprecated `predicate`. */
export function ruleFilterOf(options?: Pick<ValidationOptions, 'ruleFilter' | 'predicate'>): RuleFilter | undefined {
  const predicate = options?.predicate;
  // The deprecated form is typed for the mutable classes; these are the same live objects it always got.
  return (
    options?.ruleFilter ??
    (predicate && (({ validator, property }) => predicate(validator as unknown as ValidatorMetadata, property as unknown as PropertyMetadata | undefined)))
  );
}

/** Without a group, every rule; with one, only that group's rules. */
export function inGroup(group?: string): RuleFilter {
  return ({ validator }) => !group || validator.group === group;
}

/** The rules both filters keep. A missing filter keeps every rule. */
export function bothFilters(a: RuleFilter | undefined, b: RuleFilter | undefined): RuleFilter {
  return a && b ? (rule) => a(rule) && b(rule) : (a ?? b ?? allRules);
}
