// Internal helpers for rule filters, shared by the service and the integrations. Not exported from the package.
import type { RuleFilter, ValidationOptions } from './validation-service.js';

/** Runs every rule. */
export const allRules: RuleFilter = () => true;

/** The options' rule filter: `ruleFilter`, else the deprecated `predicate`. */
export function ruleFilterOf(options?: Pick<ValidationOptions, 'ruleFilter' | 'predicate'>): RuleFilter | undefined {
  return options?.ruleFilter ?? options?.predicate;
}

/** Without a group, every rule; with one, only that group's rules. */
export function inGroup(group?: string): RuleFilter {
  return (rule) => !group || rule.group === group;
}

/** The rules both filters keep. A missing filter keeps every rule. */
export function bothFilters(a: RuleFilter | undefined, b: RuleFilter | undefined): RuleFilter {
  return a && b ? (rule, property) => a(rule, property) && b(rule, property) : (a ?? b ?? allRules);
}
