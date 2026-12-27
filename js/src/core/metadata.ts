import { Observable, Subject } from 'rxjs';

import { type ExpressionEvaluator, SafeExpressionEvaluator } from '../expressions/index.js';
import type { EntityInfo, ValidationContext, ValidationContextBase } from './context.js';
import {
  type GlobalMetadataConfig,
  type ModelValidationConfig,
  type ModelValidationMetadataLike,
  type ModelValidationMetadataMap,
  type PropertyValidationConfig,
  type RuleConfig,
  type RuleConfigLike,
  type RuleGroupConfig,
  type RuleOrGroupConfig,
  isModelTypeKey,
  isRuleGroupConfig,
} from './metadata-config.js';
import { type Validator, type ValidatorFactory, errorKey } from './validator.js';

/** Thrown for metadata that cannot be honoured (unknown validator, failing condition, ...). */
export class ValidationConfigurationError extends Error {
  /** The error's name, `ValidationConfigurationError`. */
  override readonly name = 'ValidationConfigurationError';
}

/** Substitutes the context used to evaluate conditions (e.g. evaluate against a parent entity). */
export type ConditionContextResolver = (context: ValidationContext) => ValidationContext;

const identityResolver: ConditionContextResolver = (context) => context;

/**
 * One rule, as it runs for a model type: an entry in the metadata (or from a rule source, or a shorthand such as
 * `required`) with the validator that enforces it, the validator's settings and message, and when it applies.
 *
 * Global rules, and rules inherited through `extends` or a property's `from`, are shared between model types in the
 * metadata; each model type gets its own `RuleInfo`s for them, so {@link model} is always the model type the rule
 * runs for.
 */
export class RuleInfo {
  /** The rule as the metadata has it. A rule given as just a validator name is `{ validator: name }`. */
  readonly config: RuleConfig;
  private readonly instances = new Map<boolean, Validator>();

  /** Created by the framework, from the metadata. */
  constructor(
    config: RuleConfigLike,
    /** The model type being validated. */
    readonly model: ModelMetadata,
    /** The property, for a property rule; undefined for a model-level rule. */
    readonly property?: PropertyMetadata,
    private readonly groupConfig?: RuleGroupConfig,
    /**
     * True for a rule from `global` in the metadata, which every model type runs. False for a model type's or property's
     * own rules, and for those it inherits through `extends` or `from`.
     */
    readonly isGlobal = false,
  ) {
    this.config = typeof config === 'string' ? { validator: config } : config;
    if (!this.config.validator) {
      const where = describeWhere(model.modelType, property?.propertyName);
      if ('name' in this.config) {
        throw migrationError(where);
      }
      throw new ValidationConfigurationError(`A rule of ${where} names no validator: ${JSON.stringify(config)}`);
    }
  }

  /** The name of the validator that enforces the rule. */
  get validator(): string {
    return this.config.validator;
  }

  /** The rule's stable identifier, if it has one. */
  get id(): string | undefined {
    return this.config.id;
  }

  /** The validator's settings, and the message template. */
  get context(): Partial<ValidationContextBase> | undefined {
    return this.config.context;
  }

  /** True when the rule uses an asynchronous validator. */
  get async(): boolean {
    return !!this.config.async;
  }

  /** The group the rule is in; undefined for an ungrouped rule. */
  get group(): string | undefined {
    return this.groupConfig?.group;
  }

  /** The expression that decides whether the rule applies; undefined when it always does. */
  get condition(): string | undefined {
    return this.config.condition;
  }

  /** For a model-level rule: the properties its errors are about (`propertyNames` in the metadata). */
  get propertyNames(): readonly string[] | undefined {
    return this.config.propertyNames;
  }

  /** Evaluates the `condition` (if any). Variables: `context`, `model`, `value`, `isClient`, `isServer` and the expression scope. */
  evalCondition(context: ValidationContext, contextResolver: ConditionContextResolver = identityResolver): boolean {
    const condition = this.config.condition;
    if (!condition) {
      return true;
    }
    const resolved = contextResolver(context);
    try {
      return !!this.model.owner.expressionEvaluator.evaluate(condition, {
        ...resolved.expressionScope,
        context: resolved,
        model: resolved.model,
        value: resolved.propertyName && resolved.model != null ? resolved.model[resolved.propertyName] : resolved.model,
        isClient: resolved.isClient,
        isServer: resolved.isServer,
      });
    } catch (e) {
      throw new ValidationConfigurationError(
        `Condition '${condition}' failed for validator '${this.validator}' and model type '${resolved.modelType}': ${(e as Error).message}`,
        { cause: e },
      );
    }
  }

  /** Returns the validator that enforces the rule (created once per rule). */
  getValidator(): Validator {
    const cached = this.instances.get(this.async);
    if (cached) {
      return cached;
    }
    const factories = this.model.owner.validatorFactories.filter((f) => f.name === this.validator);
    if (factories.length === 0) {
      throw new ValidationConfigurationError(`No validator factory registered with name '${this.validator}'.`);
    }
    // Several factories may share a name (e.g. a sync and an async 'unique' validator); pick by async-ness.
    const validator = factories.map((f) => f.fn(this.group, this.context)).find((v) => v.isAsync === this.async);
    if (!validator) {
      throw new ValidationConfigurationError(
        `No ${this.async ? 'asynchronous' : 'synchronous'} validator registered with name '${this.validator}'.`,
      );
    }
    validator.rule = this;
    this.instances.set(this.async, validator);
    return validator;
  }
}

/** A rule config with the group it is in, before it becomes a {@link RuleInfo} of a model type. */
interface RuleEntry {
  readonly config: RuleConfigLike;
  readonly group?: RuleGroupConfig;
  /** True for a rule from `global`. */
  readonly isGlobal?: boolean;
}

function toRuleEntries(configs: readonly RuleOrGroupConfig[] | undefined, isGlobal = false): RuleEntry[] {
  return (configs ?? []).flatMap((config) =>
    isRuleGroupConfig(config) ? (config.rules ?? []).map((rule) => ({ config: rule, group: config, isGlobal })) : [{ config, isGlobal }],
  );
}

/** Rules that apply to every model type. Each model type makes its own {@link RuleInfo}s of them. */
export class GlobalMetadata {
  /** The global rules from all metadata maps. */
  readonly ruleConfigs: readonly RuleOrGroupConfig[];

  /** Created by the framework, from the `global` section of each metadata map. */
  constructor(configs: GlobalMetadataConfig[]) {
    this.ruleConfigs = configs.flatMap((c) => c.rules ?? []);
  }
}

/** A property another property inherits its rules from (`"from": "Customer.email"`). */
export interface PropertyReference {
  /** The model type that has the property. */
  readonly modelType: string;
  /** The property's name. */
  readonly propertyName: string;
}

/** Validation metadata for one property of a model. */
export class PropertyMetadata {
  private _rules?: RuleInfo[];
  private _resolvedConfigs?: readonly PropertyValidationConfig[];
  private resolving = false;
  private readonly owner: ValidationMetadata;

  /** Created by the framework, from the metadata. */
  constructor(
    /** The property's name. */
    readonly propertyName: string,
    /** This property's own configs (merged from all metadata maps and `extends`), without the inherited `from` rules. */
    readonly configs: readonly PropertyValidationConfig[],
    /** The model type the property belongs to. With `extends`, each model type has its own property metadata. */
    readonly model: ModelMetadata,
  ) {
    this.owner = model.owner;
  }

  /** The property whose rules this one inherits (`from`), if any. */
  get from(): PropertyReference | undefined {
    const from = lastDefined(this.configs.map((c) => c.from));
    if (!from) {
      return undefined;
    }
    const dot = from.indexOf('.');
    return dot < 0 ? { modelType: from, propertyName: this.propertyName } : { modelType: from.slice(0, dot), propertyName: from.slice(dot + 1) };
  }

  /**
   * The configs that make up this property: the inherited ones (`from`: first the rule sources, then the referenced
   * property's metadata, recursively), followed by this property's own. Later configs win for scalar settings.
   */
  get resolvedConfigs(): readonly PropertyValidationConfig[] {
    if (this._resolvedConfigs) {
      return this._resolvedConfigs;
    }
    const from = this.from;
    if (!from) {
      return (this._resolvedConfigs = this.configs);
    }
    if (this.resolving) {
      throw new ValidationConfigurationError(`Property '${this.propertyName}' has a circular 'from' chain through '${from.modelType}.${from.propertyName}'.`);
    }
    this.resolving = true;
    try {
      const fromSources = this.owner.ruleSources
        .map((source) => source.getPropertyRules(from.modelType, from.propertyName))
        .filter((c): c is PropertyValidationConfig => !!c);
      const fromMetadata = this.owner.getModelMetadata(from.modelType).getProperty(from.propertyName)?.resolvedConfigs;
      if (fromSources.length === 0 && !fromMetadata) {
        throw new ValidationConfigurationError(
          `Property '${this.propertyName}' inherits from '${from.modelType}.${from.propertyName}', which has no metadata and no rule source knows.`,
        );
      }
      return (this._resolvedConfigs = [...fromSources, ...(fromMetadata ?? []), ...this.configs]);
    } finally {
      this.resolving = false;
    }
  }

  /** The name messages use for the property; undefined when neither the metadata nor a rule source sets one. */
  get displayName(): string | undefined {
    return lastDefined(this.resolvedConfigs.map((c) => c.displayName));
  }

  /** The property's rules: inherited (`from`), its own, and the shorthands (`required`, `minLength`, `maxLength`). */
  get rules(): readonly RuleInfo[] {
    if (this._rules) {
      return this._rules;
    }
    const configs = this.resolvedConfigs;
    // Rule sources supply configs in code; the metadata maps were checked when they were loaded.
    const where = describeWhere(this.model.modelType, this.propertyName);
    configs.forEach((c) => checkRuleContainer(c, where));
    const rules = configs.flatMap((c) => toRuleEntries(c.rules)).map((e) => new RuleInfo(e.config, this.model, this, e.group));
    const hasUngrouped = (validator: string) => rules.some((r) => r.validator === validator && !r.group);

    const required = lastDefined(configs.map((c) => c.required));
    if (required && !hasUngrouped('required')) {
      rules.push(new RuleInfo({ validator: 'required', id: 'REQUIRED' }, this.model, this));
    }
    const minLength = lastDefined(configs.map((c) => c.minLength));
    if (minLength != null && !hasUngrouped('minLength')) {
      rules.push(new RuleInfo({ validator: 'minLength', id: 'MIN_LENGTH', context: { minLength } }, this.model, this));
    }
    const maxLength = lastDefined(configs.map((c) => c.maxLength));
    if (maxLength != null && !hasUngrouped('maxLength')) {
      rules.push(new RuleInfo({ validator: 'maxLength', id: 'MAX_LENGTH', context: { maxLength } }, this.model, this));
    }
    return (this._rules = rules);
  }

  /** Reads this property's value from a model. */
  getValue(model: unknown): unknown {
    return model == null ? undefined : (model as Record<string, unknown>)[this.propertyName];
  }
}

/** Validation metadata for a model type (an entity or any object). */
export class ModelMetadata {
  private _rules?: RuleInfo[];
  private _ruleEntries?: RuleEntry[];
  private _properties?: PropertyMetadata[];

  /** Created by the framework. Get one from {@link ValidationMetadata.getModelMetadata}. */
  constructor(
    /** The metadata this model type is part of. */
    readonly owner: ValidationMetadata,
    /** The name of the model type. */
    readonly modelType: string,
    /** The model type's own configs, one from each metadata map that defines it. */
    readonly configs: readonly ModelValidationConfig[],
  ) {}

  /** The model type this one inherits from (`extends`), if any. */
  get extends(): string | undefined {
    return lastDefined(this.configs.map((c) => c.extends));
  }

  /** The model's condition: its own, or else the parent's. */
  get condition(): string | undefined {
    return lastDefined(this.configs.map((c) => c.condition)) ?? this.parent?.condition;
  }

  /** The metadata of the model type this one inherits from, if any. */
  get parent(): ModelMetadata | undefined {
    const parentType = this.extends;
    if (!parentType) {
      return undefined;
    }
    if (parentType === this.modelType) {
      throw new ValidationConfigurationError(`Model type '${this.modelType}' cannot extend itself.`);
    }
    return this.owner.getModelMetadata(parentType);
  }

  /**
   * Model-level rules: the global rules (or the parent's), followed by this model's own. Each is a {@link RuleInfo} of
   * this model type, also those it shares with other model types.
   */
  get rules(): readonly RuleInfo[] {
    return (this._rules ??= this.ruleEntries.map((e) => new RuleInfo(e.config, this, undefined, e.group, e.isGlobal)));
  }

  /** The configs of the model-level rules: global (or the parent's), then own. */
  private get ruleEntries(): readonly RuleEntry[] {
    return (this._ruleEntries ??= [
      ...(this.parent ? this.parent.ruleEntries : toRuleEntries(this.owner.globalMetadata.ruleConfigs, true)),
      ...this.configs.flatMap((c) => toRuleEntries(c.rules)),
    ]);
  }

  /** Property metadata, including properties inherited through `extends`. Same-named properties are merged. */
  get properties(): readonly PropertyMetadata[] {
    if (this._properties) {
      return this._properties;
    }
    const byName = new Map<string, PropertyValidationConfig[]>();
    for (const p of this.parent?.properties ?? []) {
      byName.set(p.propertyName, [...p.configs]);
    }
    for (const config of this.configs) {
      for (const [name, propertyConfig] of Object.entries(config.properties ?? {})) {
        byName.set(name, [...(byName.get(name) ?? []), propertyConfig]);
      }
    }
    return (this._properties = [...byName].map(([name, configs]) => new PropertyMetadata(name, configs, this)));
  }

  /** The metadata of one property, inherited ones included; undefined when it has none. */
  getProperty(propertyName: string): PropertyMetadata | undefined {
    return this.properties.find((p) => p.propertyName === propertyName);
  }

  private keysChecked = false;

  /**
   * Throws a {@link ValidationConfigurationError} if two of the model's rules would report errors with the same key.
   * Errors are told apart by their key: error visibility, the form integrations and templates that track errors all
   * rely on it, and a second error with the same key is hidden or dropped without a word. The rules compared are the
   * model's as they run: from every metadata map, the global rules, `extends` and `from`.
   *
   * Two rules that both have a `condition` are not compared: they may never apply together, such as `required` when
   * one setting is on and `required` when it is off. The service reports the errors it actually gets with the same key
   * ({@link ValidationServiceOptions.onDuplicateErrorKey}). The service runs this check before it first validates a
   * model of the type; the result is kept until the metadata changes.
   */
  checkErrorKeys(): void {
    if (this.keysChecked) {
      return;
    }
    const rules = new Map<string, RuleInfo[]>();
    const add = (rule: RuleInfo) => {
      const key = errorKey(rule.validator, rule.group, rule.property?.propertyName, rule.id);
      rules.set(key, [...(rules.get(key) ?? []), rule]);
    };
    this.rules.forEach(add);
    this.properties.forEach((property) => property.rules.forEach(add));

    const clashes = [...rules]
      .filter(([, same]) => same.length > 1 && same.some((r) => !r.condition))
      .map(([key, same]) => `'${key}' (${same.map(describeRule).join(', ')})`);
    if (clashes.length > 0) {
      throw new ValidationConfigurationError(
        `Model type '${this.modelType}' has rules whose errors would share a key, which is how errors are told apart: ` +
          `${clashes.join('; ')}. A model-level rule's 'id' is part of its key; a property rule's key is its validator ` +
          `name, group and property. Give the rules different ids or groups, or combine them into one rule. The rules ` +
          `may come from several metadata maps, the global rules, 'extends' or 'from'.`,
      );
    }
    this.keysChecked = true;
  }

  /** The properties that have at least one asynchronous rule. */
  getAsyncProperties(): PropertyMetadata[] {
    return this.properties.filter((p) => p.rules.some((r) => r.async));
  }

  /**
   * Evaluates the model `condition` (if any) used when validating an entity store.
   * Variables: `model`, `entityInfos`, `findEntity(id, type)`, `isClient`, `isServer` and the expression scope.
   */
  evalCondition(
    entityInfos: readonly EntityInfo[],
    model: unknown,
    contextResolver: ConditionContextResolver = identityResolver,
    expressionScope: Record<string, unknown> = {},
  ): boolean {
    const condition = this.condition;
    if (!condition) {
      return true;
    }
    const resolved = contextResolver({
      model,
      modelType: this.modelType,
      metadata: this,
      isClient: true,
      isServer: false,
      messageTemplate: '',
      expressionScope,
    });
    const findEntity = (id: unknown, type: string) =>
      entityInfos.find((ei) => ei.entityType === type && (ei.entity as { id?: unknown })?.id === id)?.entity;
    try {
      return !!this.owner.expressionEvaluator.evaluate(condition, {
        findEntity,
        ...resolved.expressionScope,
        entityInfos,
        context: resolved,
        model: resolved.model,
        isClient: resolved.isClient,
        isServer: resolved.isServer,
      });
    } catch (e) {
      throw new ValidationConfigurationError(
        `Condition '${condition}' failed for model type '${this.modelType}': ${(e as Error).message}`,
        { cause: e },
      );
    }
  }
}

/**
 * Supplies the rules of model type properties that live outside the validation metadata, such as Breeze's
 * metadata. A property's `from` reference inherits them (see {@link PropertyMetadata.from}).
 */
export interface RuleSource {
  /** Validator factories the returned rules refer to. They are registered along with the metadata. */
  readonly validators?: readonly ValidatorFactory[];
  /**
   * The rules of a property, or undefined when this source doesn't know the property. Return a config, possibly
   * without rules, for every property the source knows: `from` reports a reference nobody knows as an error.
   */
  getPropertyRules(modelType: string, propertyName: string): PropertyValidationConfig | undefined;
}

/** Options of {@link ValidationMetadata}: the rules, and what is needed to run them. */
export interface ValidationMetadataOptions {
  /** Validation metadata (JSON) — one map or several to be merged. */
  metadata?: ModelValidationMetadataLike;
  /** Validator factories. Usually `[...defaultValidators, ...yourValidators]`. */
  validators?: readonly ValidatorFactory[];
  /** Evaluator for conditions and expressions. Defaults to a {@link SafeExpressionEvaluator}. */
  expressionEvaluator?: ExpressionEvaluator;
  /** Sources of property rules outside the metadata, consulted for `from` references (e.g. `breezeRuleSource`). */
  ruleSources?: readonly RuleSource[];
}

/**
 * The parsed validation metadata for all model types.
 *
 * Several metadata maps can be supplied; definitions of the same model type are merged
 * (rules and properties are concatenated, scalar settings such as `displayName` use the last value).
 */
export class ValidationMetadata {
  /** The registered validator factories, including those of the rule sources. */
  readonly validatorFactories: readonly ValidatorFactory[];
  /** Evaluates the conditions and expressions. */
  readonly expressionEvaluator: ExpressionEvaluator;
  /** The sources of property rules outside the metadata. */
  readonly ruleSources: readonly RuleSource[];

  private maps: ModelValidationMetadataMap[] = [];
  private models = new Map<string, ModelMetadata>();
  private _global?: GlobalMetadata;
  private readonly metadataChanged = new Subject<ValidationMetadata>();

  /** Parses the metadata. Throws a {@link ValidationConfigurationError} for a factory without a name or a function. */
  constructor(options: ValidationMetadataOptions = {}) {
    this.ruleSources = [...(options.ruleSources ?? [])];
    // The rule sources' factories; the same factory object registered twice counts once.
    this.validatorFactories = [...new Set([...(options.validators ?? []), ...this.ruleSources.flatMap((r) => r.validators ?? [])])];
    this.validatorFactories.forEach((factory, ix) => {
      if (!factory?.name) {
        throw new ValidationConfigurationError(`Validator factory #${ix} lacks a name.`);
      }
      if (typeof factory.fn !== 'function') {
        throw new ValidationConfigurationError(`Validator factory '${factory.name}' lacks a factory function.`);
      }
    });
    this.expressionEvaluator = options.expressionEvaluator ?? new SafeExpressionEvaluator();
    this.setMetadata(options.metadata ?? [], true);
  }

  /** Emits after {@link setMetadata} replaces the metadata. Entity store validations re-run on this. */
  get metadataChanged$(): Observable<ValidationMetadata> {
    return this.metadataChanged.asObservable();
  }

  /** The rules that apply to every model type. */
  get globalMetadata(): GlobalMetadata {
    return (this._global ??= new GlobalMetadata(this.maps.map((m) => m.global ?? {})));
  }

  /** Model types with explicit metadata. */
  get modelTypes(): string[] {
    return [...new Set(this.maps.flatMap((m) => Object.keys(m).filter(isModelTypeKey)))];
  }

  /**
   * Returns metadata for a model type. Types without explicit metadata get a metadata object
   * containing only the global rules.
   */
  getModelMetadata(modelType: string): ModelMetadata {
    let model = this.models.get(modelType);
    if (!model) {
      const configs = this.maps
        .map((m) => (m as Record<string, ModelValidationConfig | undefined>)[modelType])
        .filter((c): c is ModelValidationConfig => !!c);
      model = new ModelMetadata(this, modelType, configs);
      this.models.set(modelType, model);
    }
    return model;
  }

  /** All model metadata with explicit configuration. */
  getModelMetadatas(): ModelMetadata[] {
    return this.modelTypes.map((t) => this.getModelMetadata(t));
  }

  /** Replaces the metadata (e.g. after loading it from the server) and notifies subscribers. */
  setMetadata(metadata: ModelValidationMetadataLike, suppressChangeEvent = false): void {
    const list = Array.isArray(metadata) ? metadata : [metadata];
    const maps = list.flatMap((m) => (Array.isArray(m) ? m : [m])).filter((m): m is ModelValidationMetadataMap => !!m);
    maps.forEach(checkFormat);
    this.maps = maps;
    this.models.clear();
    this._global = undefined;
    if (!suppressChangeEvent) {
      this.metadataChanged.next(this);
    }
  }

  /** Adds metadata maps to the existing metadata and notifies subscribers. */
  addMetadata(metadata: ModelValidationMetadataLike): void {
    const list = Array.isArray(metadata) ? metadata : [metadata];
    this.setMetadata([...this.maps, ...list.flatMap((m) => (Array.isArray(m) ? m : [m]))]);
  }
}

/** A rule as an error message names it: `property 'city': 'expression' (id 'CITY_FORMAT', group 'submit')`. */
function describeRule(rule: RuleInfo): string {
  const details = [rule.id ? `id '${rule.id}'` : '', rule.group ? `group '${rule.group}'` : '', rule.condition ? 'with a condition' : '']
    .filter(Boolean)
    .join(', ');
  const propertyName = rule.property?.propertyName;
  return `${propertyName ? `property '${propertyName}'` : 'model-level'}: '${rule.validator}'${details ? ` (${details})` : ''}`;
}

/** Where in the metadata something is, for error messages: `model type 'Customer', property 'email'`. */
function describeWhere(modelType: string, propertyName?: string): string {
  return `model type '${modelType}'${propertyName ? `, property '${propertyName}'` : ''}`;
}

/** The error for metadata in the format before 0.4.0, which is not read. */
function migrationError(where: string): ValidationConfigurationError {
  return new ValidationConfigurationError(
    `Validation metadata in the old format at ${where}: 'validators' is now 'rules' (IdeaBlade Validation 0.4.0); in a ` +
      `rule, 'name' is now 'validator'. Open the metadata in IdeaBlade Validation Editor to migrate it.`,
  );
}

/**
 * Throws the migration error for metadata in the format before 0.4.0: a `validators` key, or a rule with `name` and
 * no `validator`. Such metadata would otherwise validate nothing, without a word.
 */
function checkFormat(map: ModelValidationMetadataMap): void {
  if (typeof map !== 'object') {
    return;
  }
  if (map.global) {
    checkRuleContainer(map.global, `'global'`);
  }
  for (const [modelType, model] of Object.entries(map)) {
    if (!isModelTypeKey(modelType) || typeof model !== 'object' || model === null || Array.isArray(model)) {
      continue;
    }
    const modelConfig = model as ModelValidationConfig;
    checkRuleContainer(modelConfig, describeWhere(modelType));
    for (const [propertyName, property] of Object.entries(modelConfig.properties ?? {})) {
      if (typeof property === 'object' && property !== null) {
        checkRuleContainer(property, describeWhere(modelType, propertyName));
      }
    }
  }
}

/** Checks the format of something that has rules: `global`, a model type, a property. See {@link checkFormat}. */
function checkRuleContainer(container: { readonly rules?: readonly RuleOrGroupConfig[] }, where: string): void {
  if ('validators' in container) {
    throw migrationError(where);
  }
  for (const entry of Array.isArray(container.rules) ? container.rules : []) {
    if (isRuleGroupConfig(entry)) {
      const groupWhere = `${where}, group '${entry.group}'`;
      if ('validators' in entry) {
        throw migrationError(groupWhere);
      }
      (Array.isArray(entry.rules) ? entry.rules : []).forEach((rule) => checkRule(rule, groupWhere));
    } else {
      checkRule(entry, where);
    }
  }
}

function checkRule(rule: RuleConfigLike, where: string): void {
  if (typeof rule === 'object' && rule !== null && 'name' in rule && !('validator' in rule)) {
    throw migrationError(`${where}, rule '${String((rule as { name: unknown }).name)}'`);
  }
}

function lastDefined<T>(values: (T | undefined)[]): T | undefined {
  for (let i = values.length - 1; i >= 0; i--) {
    if (values[i] !== undefined) {
      return values[i];
    }
  }
  return undefined;
}
