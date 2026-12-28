/**
 * Breeze (breeze-client 3) integration.
 *
 * Two directions:
 * 1. Breeze → this framework: `breezeValidator` is a validator named `breeze` that runs Breeze's own
 *    validation and reports Breeze's errors as ValidationErrors: sync validators from `validateModelSync`, sync and
 *    async validators (`validateEntityAsync()`, Breeze 3) from `validateModelAsync` and `validate`.
 *    Typically used by a global rule in the metadata: `{ "global": { "rules": ["breeze"] } }`.
 * 2. This framework → Breeze: `installBreezeValidators` adds Breeze `Validator`s to the entity types of a
 *    MetadataStore so that Breeze's own validation (property changes, `validateEntity`, save) runs the metadata rules.
 *    `validationErrorsOf` returns the ValidationErrors behind a Breeze error that one of them recorded.
 *
 * Plus `breezeEntityStore` to validate the contents of an EntityManager with `ValidationService.validateEntityStore`.
 *
 * @module ideablade-validation/breeze
 */
import {
  type Entity,
  type EntityManager,
  EntityState,
  type EntityType,
  type MetadataStore,
  Validator as BreezeValidator,
  type ValidationMessageContext,
  type ValidationError as BreezeValidationError,
} from 'breeze-client';
import { type Observable, defer, firstValueFrom } from 'rxjs';

import type { EntityInfo, ValidationContext, ValidationContextBase, ValidatorFunctionContext } from '../core/context.js';
import { createEntityStore } from '../core/entity-store.js';
import type { RuleInfo, RuleSource } from '../core/metadata.js';
import { allRules } from '../core/rule-filter.js';
import { ValidationError, getPath } from '../core/validation-error.js';
import type {
  ModelTypeResolver,
  NotifyingEntityStore,
  ReadonlyMetadata,
  RuleFilter,
  ValidationOptions,
  ValidationService,
} from '../core/validation-service.js';
import { type Validator, ValidatorBase, type ValidatorFactory } from '../core/validator.js';

/** True for Breeze entities (objects with an entityAspect). */
export function isBreezeEntity(value: unknown): value is Entity {
  return typeof value === 'object' && value !== null && 'entityAspect' in value && 'entityType' in value;
}

/**
 * Model type resolver for Breeze entities: the entity type's short name; undefined for anything else.
 * Register it with `modelTypeResolvers: [breezeModelType]` (Angular: `provideValidation({ modelTypeResolvers: [breezeModelType] })`).
 */
export const breezeModelType: ModelTypeResolver = (model) => (isBreezeEntity(model) ? model.entityType.shortName : undefined);

/**
 * For `ErrorVisibility`: whether a model is new, so the errors it starts with wait until the user gets to them.
 * A Breeze entity is new while it is added (`EntityState.Added`); loaded entities show all their errors. Anything else,
 * such as a view model, counts as new.
 *
 * @example new ErrorVisibility({ isNew: breezeIsNew })
 */
export function breezeIsNew(model: object): boolean {
  return isBreezeEntity(model) ? model.entityAspect.entityState.isAdded() : true;
}

/**
 * The entity states that count as "in the store": Unchanged, Added and Modified. Deleted entities stay in the manager
 * until saved, but they are on their way out; detached entities aren't in it at all.
 */
const LIVE_STATES = [EntityState.Unchanged, EntityState.Added, EntityState.Modified];

/** The live entities of a manager (see {@link LIVE_STATES}), optionally of some types and in some states. */
function liveEntities(manager: EntityManager, entityTypes?: string | string[], states: EntityState[] = LIVE_STATES): Entity[] {
  return manager.getEntities(entityTypes, states.filter((st) => !st.isDetached())) as Entity[];
}


/** A Breeze data or navigation property: both carry validators and a display name. */
type BreezeProperty = { readonly name: string; readonly validators: BreezeValidator[]; readonly displayName?: string };

/**
 * Validator `breezeProperty`: runs the Breeze validators of one entity property (`context.breezeProperty`) against a
 * value, without an entity. Used by {@link breezeRuleSource} so that a view model property declared with
 * `"from": "StaffingResource.firstName"` gets the rules Breeze built from the server model. `validateModelSync` runs
 * Breeze's sync validators; `validateModelAsync` and `validate` run all of them, sync and async.
 *
 * `validateAsync` is only there when the property has async Breeze validators. Without them the rule is plain sync,
 * so a form isn't left pending, waiting for an async check that has nothing to do.
 */
export class BreezePropertyValidator extends ValidatorBase implements Validator {
  /** Always false. {@link validateAsync} runs the asynchronous validators. */
  readonly isAsync = false;
  declare rule?: RuleInfo;
  /** Runs all of the property's Breeze validators, sync and async; present only when it has async ones. */
  readonly validateAsync?: (value: unknown, context?: ValidationContext) => Observable<ValidationError[] | null>;

  /**
   * Created by {@link breezePropertyValidator}. `context.breezeProperty` is the Breeze property whose validators run.
   */
  constructor(group?: string, context?: Partial<ValidationContextBase>) {
    super('breezeProperty', group, { ...context, messageTemplate: context?.messageTemplate || 'Breeze validation error' });
    if ((context?.breezeProperty as BreezeProperty | undefined)?.validators.some((v) => v.isAsync)) {
      this.validateAsync = (value, context) => this.validateAll(value, context);
    }
  }

  /** Creates the validator, as the {@link breezePropertyValidator} factory does. */
  static create(group?: string, context?: Partial<ValidationContextBase>): BreezePropertyValidator {
    return new BreezePropertyValidator(group, context);
  }

  /** Runs the property's synchronous Breeze validators. Returns their errors, or null when the value is valid. */
  validate(value: unknown, context?: ValidationContext): ValidationError[] | null {
    const ctx = this.getValidatorFunctionContext(value, context);
    const property = ctx.breezeProperty as BreezeProperty;
    return checkBreezeProperty(this, property, property.validators.filter((v) => !v.isAsync), value, ctx);
  }

  private validateAll(value: unknown, context?: ValidationContext): Observable<ValidationError[] | null> {
    return defer(async () => {
      const ctx = this.getValidatorFunctionContext(value, context);
      const property = ctx.breezeProperty as BreezeProperty;
      const breezeContext = breezeMessageContext(property, ctx);
      return mapPropertyErrors(this, await Promise.all(property.validators.map((v) => v.validateAsync(value, breezeContext))), ctx);
    });
  }
}

/** Breeze formats its messages with the display name of the property being validated, not of the source property. */
function breezeMessageContext(property: BreezeProperty, ctx: ValidatorFunctionContext, entity?: unknown): ValidationMessageContext {
  return {
    ...(entity ? { entity } : {}),
    property,
    propertyName: property.name,
    displayName: ctx.displayName || property.displayName || ctx.propertyName || property.name,
  } as ValidationMessageContext;
}

/** Runs Breeze property validators on a value and maps their errors (sync validators only). */
function checkBreezeProperty(
  validator: Validator,
  property: BreezeProperty,
  validators: BreezeValidator[],
  value: unknown,
  ctx: ValidatorFunctionContext,
  entity?: unknown,
): ValidationError[] | null {
  const breezeContext = breezeMessageContext(property, ctx, entity);
  return mapPropertyErrors(validator, validators.map((v) => v.validate(value, breezeContext)), ctx);
}

/** Maps the errors of Breeze property validators. Keys follow the framework's convention (`required_firstName`). */
function mapPropertyErrors(validator: Validator, results: (BreezeValidationError | null)[], ctx: ValidatorFunctionContext): ValidationError[] | null {
  const errors = results.filter((e): e is BreezeValidationError => !!e);
  if (errors.length === 0) {
    return null;
  }
  return errors.map((breezeError) => {
    const name = breezeError.validator?.name ?? breezeError.key;
    const key = [name, validator.group, ctx.propertyName].filter(Boolean).join('_');
    const errorCtx = { ...ctx, messageTemplate: breezeError.errorMessage, breezeError } as ValidatorFunctionContext;
    return new BreezeMappedValidationError(key, errorCtx, validator, breezeError.errorMessage);
  });
}

/** Factory for the `breezeProperty` validator ({@link breezeRuleSource} registers it). */
export const breezePropertyValidator: ValidatorFactory = { name: 'breezeProperty', fn: BreezePropertyValidator.create };

/**
 * A rule source for Breeze's metadata: a property declared with `"from": "StaffingResource.firstName"` inherits the
 * validators Breeze has for that entity property (from the server model's `[Required]`, `[StringLength]` and so on,
 * plus any you added) and its display name. Pass the MetadataStore, or a function returning it if it is loaded later.
 *
 * @example
 * createValidationService({ metadata, ruleSources: [breezeRuleSource(manager.metadataStore)] });
 * // Angular: provideRuleSources(() => breezeRuleSource(inject(EntityManagerProvider).metadataStore))
 */
export function breezeRuleSource(metadataStore: MetadataStore | (() => MetadataStore)): RuleSource {
  const store = typeof metadataStore === 'function' ? metadataStore : () => metadataStore;
  return {
    validators: [breezePropertyValidator],
    getPropertyRules(modelType, propertyName) {
      const type = store().getStructuralType(modelType, true) as EntityType | null;
      const property = type?.getProperty?.(propertyName) as BreezeProperty | null | undefined;
      if (!property) {
        return undefined;
      }
      return {
        ...(property.displayName ? { displayName: property.displayName } : {}),
        rules: property.validators.length ? [{ validator: 'breezeProperty', context: { breezeProperty: property } }] : [],
      };
    },
  };
}

/**
 * Validator `breeze`: runs Breeze's own validation rules for the model (an entity) and reports their errors as
 * framework errors. `validateModelSync` runs Breeze's sync validators; `validateModelAsync` and `validate` run all of
 * them, sync and async (Breeze 3), as Breeze does on save.
 *
 * It runs each property's validators, and the entity type's, on the values of the model it's given - an entity, or a
 * form's view of one that holds the fields' values - and records nothing on the entity: no Breeze validation errors,
 * no Breeze events. So it can run while a UI renders, and the entity's own validation state stays Breeze's.
 */
export class BreezeValidationAdapter extends ValidatorBase implements Validator {
  /** Always false. {@link validateAsync} runs the asynchronous validators. */
  readonly isAsync = false;
  declare rule?: RuleInfo;

  /** Created by {@link breezeValidator}. */
  constructor(group?: string, context?: Partial<ValidationContextBase>) {
    super('breeze', group, { ...context, messageTemplate: context?.messageTemplate || 'Breeze validation error' });
  }

  /** Creates the validator, as the {@link breezeValidator} factory does. */
  static create(group?: string, context?: Partial<ValidationContextBase>): BreezeValidationAdapter {
    return new BreezeValidationAdapter(group, context);
  }

  /**
   * Runs the entity's synchronous Breeze validators. Returns their errors, or null when it is valid or not a Breeze
   * entity.
   */
  validate(value: unknown, context?: ValidationContext): ValidationError[] | null {
    if (!isBreezeEntity(value) || isRunning(value)) {
      return null;
    }
    return this.validateRules(value, context, false) as ValidationError[] | null;
  }

  /** Runs all of the entity's Breeze validators, sync and async. */
  validateAsync(value: unknown, context?: ValidationContext): Observable<ValidationError[] | null> {
    return defer(async () => (!isBreezeEntity(value) || isRunning(value) ? null : this.validateRules(value, context, true)));
  }

  /**
   * Runs the entity's Breeze validators - each property's, then the entity type's - on the values of
   * the model it's given (an entity, or a form's view of one), without recording errors on the entity
   * or raising Breeze events: validation can run while a UI renders.  With `includeAsync`, Breeze's
   * async validators run too.  Rules that installBreezeValidators added are left out; the framework
   * runs them itself.
   */
  private validateRules(model: Entity, context: ValidationContext | undefined, includeAsync: false): ValidationError[] | null;
  private validateRules(model: Entity, context: ValidationContext | undefined, includeAsync: true): Promise<ValidationError[] | null>;
  private validateRules(model: Entity, context: ValidationContext | undefined, includeAsync: boolean): ValidationError[] | null | Promise<ValidationError[] | null> {
    const ctx = this.getValidatorFunctionContext(model, context);
    const entity = ctx.originalModel ?? model;
    const type = model.entityType as EntityType;
    const own = (validators: BreezeValidator[]) => validators.filter((v) => !INSTALLED.has(v));
    const checks: { validators: BreezeValidator[]; run: (v: BreezeValidator) => BreezeValidationError | null | Promise<BreezeValidationError | null>; ctx: ValidatorFunctionContext }[] = [];

    for (const property of [...type.dataProperties, ...type.navigationProperties] as BreezeProperty[]) {
      const value = getPath(model, property.name);
      const propertyCtx = {
        ...ctx,
        propertyName: property.name,
        displayName: ctx.metadata?.getProperty(property.name)?.displayName,
        value,
      } as ValidatorFunctionContext;
      const breezeContext = breezeMessageContext(property, propertyCtx, entity);
      checks.push({
        validators: own(property.validators),
        run: (v) => (v.isAsync ? v.validateAsync(value, breezeContext) : v.validate(value, breezeContext)),
        ctx: propertyCtx,
      });
    }
    const entityContext = { entity: model } as unknown as ValidationMessageContext;
    checks.push({
      validators: own(type.validators),
      run: (v) => (v.isAsync ? v.validateAsync(model, entityContext) : v.validate(model, entityContext)),
      ctx,
    });

    const collect = (results: (BreezeValidationError | null)[][]) => {
      const errors = checks.flatMap((check, i) => mapPropertyErrors(this, results[i], check.ctx) ?? []);
      return errors.length ? errors : null;
    };
    if (!includeAsync) {
      return collect(checks.map((check) => check.validators.filter((v) => !v.isAsync).map((v) => check.run(v) as BreezeValidationError | null)));
    }
    return Promise.all(checks.map((check) => Promise.all(check.validators.map((v) => check.run(v))))).then(collect);
  }
}

/** A ValidationError carrying a message already formatted by Breeze. */
export class BreezeMappedValidationError extends ValidationError {
  /** `breezeMessage` is the message to report. */
  constructor(
    key: string,
    context: ValidatorFunctionContext,
    validator: Validator,
    private readonly breezeMessage: string,
  ) {
    super(key, context, validator);
  }

  override getErrorMessage(): string {
    return this.breezeMessage;
  }
}

/** Factory for the `breeze` validator. */
export const breezeValidator: ValidatorFactory = { name: 'breeze', fn: BreezeValidationAdapter.create };

/** Marker set on an entityAspect while metadata rules run from inside Breeze, to avoid recursion with the `breeze` validator. */
const RUNNING = Symbol('ideablade-validation-running');

/** Breeze validators added by {@link installBreezeValidators}; the `breeze` validators skip their errors. */
const INSTALLED = new WeakSet<BreezeValidator>();

function isRunning(entity: Entity): boolean {
  return !!(entity.entityAspect as { [RUNNING]?: boolean })[RUNNING];
}

/** The options of {@link installBreezeValidators}. */
export interface InstallBreezeValidatorsOptions {
  /** Entity type short names to install on. Default: every entity type that has metadata or global rules. */
  entityTypes?: string[];
  /** Options passed to each validation (ruleFilter, context, ...). */
  validationOptions?: ValidationOptions;
  /** Also install async validators (run by Breeze on save and validateEntityAsync). Default true. */
  includeAsync?: boolean;
  /** Validator name prefix used in Breeze. Default `ideablade`. */
  name?: string;
}

/**
 * Adds Breeze validators to the entity types of a MetadataStore that run this framework's metadata rules:
 * one per property with metadata (so errors attach to the property and re-validate on change) and one
 * entity-level validator for model-level rules. Returns a function that removes them again (Breeze keeps
 * errors already recorded by removed validators; call `entityAspect.clearValidationErrors()` to drop them).
 */
export function installBreezeValidators(
  metadataStore: MetadataStore,
  service: ValidationService,
  options: InstallBreezeValidatorsOptions = {},
): () => void {
  const prefix = options.name ?? 'ideablade';
  const includeAsync = options.includeAsync ?? true;
  const installed: { list: BreezeValidator[]; validator: BreezeValidator }[] = [];
  const add = (list: BreezeValidator[], validator: BreezeValidator) => {
    list.push(validator);
    installed.push({ list, validator });
  };

  const entityTypes = (metadataStore.getEntityTypes() as EntityType[]).filter(
    (t) => 'keyProperties' in t && (!options.entityTypes || options.entityTypes.includes(t.shortName)),
  );

  for (const entityType of entityTypes) {
    const modelType = entityType.shortName;
    const modelMetadata = service.validationMetadata.getModelMetadata(modelType);
    const notBreeze = (rule: ReadonlyMetadata<RuleInfo>) => rule.validator !== 'breeze';
    const userFilter = options.validationOptions?.ruleFilter ?? allRules;

    const run = (entity: Entity, ruleFilter: RuleFilter, async: boolean): Promise<ValidationError[]> | ValidationError[] => {
      const opts: ValidationOptions = {
        store: entity.entityAspect.entityManager ? (type: string) => liveEntities(entity.entityAspect.entityManager!, type) : () => [],
        ...options.validationOptions,
        // The async Breeze validator runs only the async rules; the sync one already covers the others.
        ruleFilter: (rule) => notBreeze(rule) && (!async || rule.async) && userFilter(rule) && ruleFilter(rule),
      };
      const aspect = entity.entityAspect as { [RUNNING]?: boolean };
      aspect[RUNNING] = true;
      try {
        return async ? firstValueFrom(service.validateModelAsync(entity, modelType, opts)) : service.validateModelSync(entity, modelType, opts);
      } finally {
        aspect[RUNNING] = false;
      }
    };

    const makeValidator = (name: string, ruleFilter: RuleFilter, async: boolean) => {
      const context: ValidationMessageContext = {
        isAsync: async,
        messageTemplate: '%message%',
        message: (vc: ValidationMessageContext) => ((vc as { errors?: ValidationError[] }).errors ?? []).map((e) => e.errorMessage).join('; '),
      };
      const valFn = (value: unknown, ctx: ValidationMessageContext) => {
        const entity = (ctx.entity ?? value) as Entity;
        if (!isBreezeEntity(entity)) {
          return true;
        }
        const result = run(entity, ruleFilter, async);
        const finish = (errors: ValidationError[]) => {
          (ctx as { errors?: ValidationError[] }).errors = errors;
          return errors.length === 0;
        };
        return result instanceof Promise ? result.then(finish) : finish(result);
      };
      const validator = new BreezeValidator(name, valFn, context);
      INSTALLED.add(validator);
      return validator;
    };

    const modelLevel: RuleFilter = (rule) => !rule.property && notBreeze(rule);
    const hasModelRules = (async: boolean) => modelMetadata.rules.some((rule) => rule.async === async && notBreeze(rule));
    if (hasModelRules(false)) {
      add(entityType.validators, makeValidator(prefix, modelLevel, false));
    }
    if (includeAsync && hasModelRules(true)) {
      add(entityType.validators, makeValidator(`${prefix}Async`, modelLevel, true));
    }

    for (const property of modelMetadata.properties) {
      const breezeProperty = entityType.getProperty(property.propertyName);
      if (!breezeProperty) {
        continue;
      }
      const forProperty: RuleFilter = (rule) => rule.property?.propertyName === property.propertyName;
      if (property.rules.some((rule) => !rule.async)) {
        add(breezeProperty.validators, makeValidator(prefix, forProperty, false));
      }
      if (includeAsync && property.rules.some((rule) => rule.async)) {
        add(breezeProperty.validators, makeValidator(`${prefix}Async`, forProperty, true));
      }
    }
  }

  return () => {
    for (const { list, validator } of installed) {
      const ix = list.indexOf(validator);
      if (ix >= 0) {
        list.splice(ix, 1);
      }
    }
  };
}

/**
 * The ValidationErrors behind a Breeze validation error that an {@link installBreezeValidators} validator recorded. Such
 * a validator runs all the rules of a property (or the model-level rules) and records their errors as one Breeze error,
 * with the messages joined by `; `. This returns them one by one, each with its key, id, group and rule:
 *
 * ```ts
 * const submitErrors = entity.entityAspect.getValidationErrors().flatMap(validationErrorsOf).filter((e) => e.group === 'submit');
 * ```
 *
 * Empty for a Breeze error from any other validator, such as Breeze's own `required` or `maxLength`.
 */
export function validationErrorsOf(breezeError: BreezeValidationError): ValidationError[] {
  if (!breezeError.validator || !INSTALLED.has(breezeError.validator)) {
    return [];
  }
  return [...((breezeError.context as { errors?: ValidationError[] } | undefined)?.errors ?? [])];
}

/** The options of {@link breezeEntityStore}. */
export interface BreezeEntityStoreOptions {
  /** Only include these entity types (short names). */
  entityTypes?: string[];
  /**
   * Only include entities in these states. Default: Unchanged, Added and Modified. Deleted entities stay in the
   * manager until saved, but they are on their way out, so they are neither validated nor seen by `store(type)`
   * (the `unique` validator, expressions). Detached entities are never included.
   */
  entityStates?: EntityState[];
}

/**
 * Wraps a Breeze EntityManager as an `EntityStore`; emits whenever entities are added, removed or changed.
 * Deleted and detached entities are left out by default (see {@link BreezeEntityStoreOptions.entityStates}).
 */
export function breezeEntityStore(manager: EntityManager, options: BreezeEntityStoreOptions = {}): NotifyingEntityStore {
  const query = (entityTypes?: string | string[]) => liveEntities(manager, entityTypes, options.entityStates);
  return createEntityStore({
    entities: () => query(options.entityTypes).map((entity) => ({ entityType: entity.entityType.shortName, entity })),
    changes: (notify) => {
      const token = manager.entityChanged.subscribe(notify);
      return () => manager.entityChanged.unsubscribe(token);
    },
    getEntities: (entityType) => query(entityType),
  });
}

/** Re-export for convenience. */
export { EntityState };
