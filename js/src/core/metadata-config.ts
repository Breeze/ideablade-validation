/**
 * JSON shape of validation metadata. See spec/validation-metadata.schema.json and docs/metadata.md.
 *
 * @example
 * {
 *   "global": { "rules": ["breeze"] },
 *   "Customer": {
 *     "condition": "!model.isArchived",
 *     "rules": [{ "validator": "expression", "context": { "expression": "model.orders.length > 0", "messageTemplate": "A customer needs an order" } }],
 *     "properties": {
 *       "email": { "displayName": "E-mail", "required": true, "maxLength": 100, "rules": ["email"] }
 *     }
 *   }
 * }
 */
import type { ValidationContextBase } from './context.js';

/** `$comment` in the metadata: a string, or an array of strings for one paragraph each. */
export type MetadataComment = string | string[];

/** One rule in the metadata: the validator that enforces it, its settings and message, and when it applies. */
export interface RuleConfig {
  /** A note for the people who maintain the metadata; ignored when validating. */
  $comment?: MetadataComment;
  /** Name of the registered validator that enforces the rule. */
  validator: string;
  /** Optional stable identifier of the rule, reported as `ValidationError.id`. */
  id?: string;
  /** The validator's settings for this rule, and the message template. */
  context?: Partial<ValidationContextBase>;
  /** True to use the asynchronous validator registered under the `validator` name. */
  async?: boolean;
  /** Expression; the rule only applies when it evaluates truthy. */
  condition?: string;
  /**
   * For a model-level rule: the properties its errors are about, such as `["startDate", "endDate"]` for a
   * rule that compares them. Reported as `ValidationError.propertyNames`, so a form shows the error on each of
   * those fields.
   */
  propertyNames?: string[];
}

/** A validator name (a rule with that validator's defaults) or a full rule. */
export type RuleConfigLike = string | RuleConfig;

/** A named group of rules, e.g. rules that only apply during a particular workflow step. */
export interface RuleGroupConfig {
  /** A note for the people who maintain the metadata; ignored when validating. */
  $comment?: MetadataComment;
  /** The name of the group. */
  group: string;
  /** The rules in the group. */
  rules: RuleConfigLike[];
}

/** An entry in a list of rules: a rule, or a group of them. */
export type RuleOrGroupConfig = RuleConfigLike | RuleGroupConfig;

/** The rules and settings of one property. */
export interface PropertyValidationConfig {
  /** A note for the people who maintain the metadata; ignored when validating. */
  readonly $comment?: MetadataComment;
  /**
   * Inherit the rules of another model type's property: `"Customer"` for the property of the same name, or
   * `"Customer.email"`. The property gets that property's rules and `displayName`, from the metadata and from
   * the registered rule sources (such as Breeze's metadata); its own settings are added on top. Typical for view
   * models that edit some of an entity's properties.
   */
  readonly from?: string;
  /** The name messages use for the property. Default: the property name. */
  readonly displayName?: string;
  /** Shorthand for a rule with the `required` validator (id `REQUIRED`). */
  readonly required?: boolean;
  /** Shorthand for a rule with the `minLength` validator (id `MIN_LENGTH`). */
  readonly minLength?: number;
  /** Shorthand for a rule with the `maxLength` validator (id `MAX_LENGTH`). */
  readonly maxLength?: number;
  /** The property's rules, in addition to the shorthands. */
  readonly rules?: RuleOrGroupConfig[];
}

/** The properties of a model type, by name. */
export interface PropertyValidationConfigMap {
  [propertyName: string]: PropertyValidationConfig;
}

/** The rules of one model type: about the model as a whole, and per property. */
export interface ModelValidationConfig {
  /** A note for the people who maintain the metadata; ignored when validating. */
  readonly $comment?: MetadataComment;
  /** Name of another model type whose rules and properties are inherited. */
  readonly extends?: string;
  /** Model-level rules; their validators receive the whole model as value. */
  readonly rules?: RuleOrGroupConfig[];
  /** The rules and settings per property. */
  readonly properties?: PropertyValidationConfigMap;
  /** Expression; models for which it is falsy are skipped when validating an entity store. */
  readonly condition?: string;
}

/** The `global` section of the metadata. */
export interface GlobalMetadataConfig {
  /** A note for the people who maintain the metadata; ignored when validating. */
  $comment?: MetadataComment;
  /** Rules applied to every model type. */
  rules?: RuleOrGroupConfig[];
}

/**
 * Validation metadata keyed by model type, plus an optional `global` section.  `$schema` and `$comment` are for
 * editors and readers; they are not model types (see {@link isModelTypeKey}).
 */
export interface ModelValidationMetadataMap {
  /** The JSON schema, for editors; ignored when validating. */
  $schema?: string;
  /** A note for the people who maintain the metadata; ignored when validating. */
  $comment?: MetadataComment;
  /** Rules that apply to every model type. */
  global?: GlobalMetadataConfig;
  [modelType: string]: ModelValidationConfig | GlobalMetadataConfig | MetadataComment | undefined;
}

/** Whether a key of a {@link ModelValidationMetadataMap} names a model type, rather than `global`, `$schema` or `$comment`. */
export function isModelTypeKey(key: string): boolean {
  return key !== 'global' && key !== '$schema' && key !== '$comment';
}

/** One or more metadata maps (arrays may be nested one level, as produced by multi providers). */
export type ModelValidationMetadataLike = ModelValidationMetadataMap | (ModelValidationMetadataMap | ModelValidationMetadataMap[])[];

/** Whether an entry in a list of rules is a group rather than a single rule. */
export function isRuleGroupConfig(config: unknown): config is RuleGroupConfig {
  return typeof config === 'object' && config !== null && !!(config as RuleGroupConfig).group;
}
