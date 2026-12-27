/**
 * Angular integration: standalone providers, injection tokens, signal helpers, reactive-forms validators and
 * template-driven-forms directives.
 *
 * @example
 * // app.config.ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     provideValidation({ metadata: validationMetadata, validators: [breezeValidator, myValidator] }),
 *     provideValidatorContext(() => ({ contextFn: () => ({ user: inject(UserService).current }) })),
 *   ],
 * };
 *
 * // component
 * readonly validation = inject(ValidationService);
 *
 * @module ideablade-validation/angular
 */
import * as i0 from '@angular/core';
import {
  ChangeDetectorRef,
  DestroyRef,
  type EnvironmentProviders,
  InjectionToken,
  type Injector,
  type OnChanges,
  type Provider,
  type Signal,
  type SimpleChanges,
  computed,
  inject,
  input,
  makeEnvironmentProviders,
  signal,
  untracked,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  type AsyncValidator,
  type AsyncValidatorFn,
  type FormGroup,
  NG_ASYNC_VALIDATORS,
  NG_VALIDATORS,
  type ValidationErrors,
  type Validator,
  type ValidatorFn,
} from '@angular/forms';
import { type Observable, type Subscription, filter, map, of, switchMap, timer } from 'rxjs';

import type { EntityInfo, GlobalValidationContext, StoreQuery, ValidatorContextProvider } from '../core/context.js';
import { createEntityStore } from '../core/entity-store.js';
import { ErrorVisibility, type ErrorVisibilityOptions } from '../core/error-visibility.js';
import type { ModelValidationMetadataLike } from '../core/metadata-config.js';
import { type RuleSource, ValidationMetadata } from '../core/metadata.js';
import type { ValidationError } from '../core/validation-error.js';
import {
  type ModelTypeResolver,
  type ModelValidationState,
  type RuleFilter,
  type EntityStore,
  type NotifyingEntityStore,
  type ValidationOptions,
  ValidationService,
  type ValidationServiceOptions,
} from '../core/validation-service.js';
import { bothFilters, inGroup } from '../core/rule-filter.js';
import type { ValidatorFactory } from '../core/validator.js';
import type { ExpressionEvaluator } from '../expressions/index.js';
import { defaultValidators } from '../validators/default-validators.js';

export { ErrorVisibility, ValidationMetadata, ValidationService };

/** Validation metadata maps (multi). */
export const VALIDATION_METADATA = new InjectionToken<ModelValidationMetadataLike[]>('IdeaBlade.ValidationMetadata');
/** Validator factories (multi). */
export const VALIDATOR_FACTORY = new InjectionToken<ValidatorFactory[]>('IdeaBlade.ValidatorFactory');
/** Context providers (multi). */
export const VALIDATOR_CONTEXT_PROVIDER = new InjectionToken<ValidatorContextProvider[]>('IdeaBlade.ValidatorContextProvider');
/** Model type resolvers (multi; the first that returns a name wins). */
export const VALIDATION_MODEL_TYPE_RESOLVER = new InjectionToken<ModelTypeResolver[]>('IdeaBlade.ValidationModelTypeResolver');
/** Rule sources, consulted for `from` references (multi). */
export const VALIDATION_RULE_SOURCE = new InjectionToken<RuleSource[]>('IdeaBlade.ValidationRuleSource');
/** Store resolvers (multi; the first that returns a lookup wins). */

/** Trusted functions/values visible to expressions (multi; objects are merged). */
export const VALIDATION_EXPRESSION_SCOPE = new InjectionToken<Record<string, unknown>[]>('IdeaBlade.ValidationExpressionScope');
/** Replaces the default safe expression evaluator. */
export const VALIDATION_EXPRESSION_EVALUATOR = new InjectionToken<ExpressionEvaluator>('IdeaBlade.ValidationExpressionEvaluator');
/** Service options (async timeout, coalescing, duplicate error keys). */
export const VALIDATION_SERVICE_OPTIONS = new InjectionToken<Pick<ValidationServiceOptions, 'asyncTimeout' | 'onAsyncTimeout' | 'coalesce' | 'onDuplicateErrorKey'>>(
  'IdeaBlade.ValidationServiceOptions',
);

/** The options of {@link provideValidation}. */
export interface ValidationConfig extends Pick<ValidationServiceOptions, 'asyncTimeout' | 'onAsyncTimeout' | 'coalesce' | 'onDuplicateErrorKey'> {
  /** Metadata maps (more can be added with {@link provideValidationMetadata} or `ValidationMetadata.setMetadata`). */
  metadata?: ModelValidationMetadataLike;
  /** Additional validator factories. */
  validators?: ValidatorFactory[];
  /** Register the generic validators. Default true. */
  includeDefaultValidators?: boolean;
  /** Trusted functions/values visible to expressions. */
  expressionScope?: Record<string, unknown>;
  /** Resolve the model type of models where none is given, such as `breezeModelType`. */
  modelTypeResolvers?: ModelTypeResolver[];

  /** Sources of property rules outside the metadata, such as `breezeRuleSource(metadataStore)`. */
  ruleSources?: RuleSource[];
  /** Replaces the default `SafeExpressionEvaluator`. */
  expressionEvaluator?: ExpressionEvaluator;
}

function flat<T>(values: readonly (T | readonly T[])[] | null): T[] {
  return (values ?? []).flatMap((v) => (Array.isArray(v) ? v : [v as T]));
}

/** Registers {@link ValidationService}, {@link ValidationMetadata} and {@link FormValidators}. */
export function provideValidation(config: ValidationConfig = {}): EnvironmentProviders {
  const providers: Provider[] = [
    {
      provide: ValidationMetadata,
      useFactory: () =>
        new ValidationMetadata({
          metadata: flat(inject(VALIDATION_METADATA, { optional: true })) as ModelValidationMetadataLike,
          validators: flat(inject(VALIDATOR_FACTORY, { optional: true })),
          expressionEvaluator: inject(VALIDATION_EXPRESSION_EVALUATOR, { optional: true }) ?? undefined,
          ruleSources: flat(inject(VALIDATION_RULE_SOURCE, { optional: true })),
        }),
    },
    {
      provide: ValidationService,
      useFactory: () =>
        new ValidationService(inject(ValidationMetadata), {
          ...(inject(VALIDATION_SERVICE_OPTIONS, { optional: true }) ?? {}),
          contextProviders: flat(inject(VALIDATOR_CONTEXT_PROVIDER, { optional: true })),
          modelTypeResolvers: flat(inject(VALIDATION_MODEL_TYPE_RESOLVER, { optional: true })),

          expressionScope: Object.assign({}, ...flat(inject(VALIDATION_EXPRESSION_SCOPE, { optional: true }))),
        }),
    },
    { provide: FormValidators, useFactory: () => new FormValidators(inject(ValidationService)) },
    { provide: VALIDATION_SERVICE_OPTIONS, useValue: { asyncTimeout: config.asyncTimeout, onAsyncTimeout: config.onAsyncTimeout, coalesce: config.coalesce, onDuplicateErrorKey: config.onDuplicateErrorKey } },
  ];
  if (config.includeDefaultValidators ?? true) {
    providers.push(...provideValidators(...defaultValidators));
  }
  if (config.validators?.length) {
    providers.push(...provideValidators(...config.validators));
  }
  if (config.metadata) {
    providers.push({ provide: VALIDATION_METADATA, useValue: config.metadata, multi: true });
  }
  if (config.modelTypeResolvers?.length) {
    providers.push(...provideModelTypeResolvers(...config.modelTypeResolvers));
  }
  if (config.ruleSources?.length) {
    providers.push(...provideRuleSources(...config.ruleSources));
  }
  if (config.expressionScope) {
    providers.push({ provide: VALIDATION_EXPRESSION_SCOPE, useValue: config.expressionScope, multi: true });
  }
  if (config.expressionEvaluator) {
    providers.push({ provide: VALIDATION_EXPRESSION_EVALUATOR, useValue: config.expressionEvaluator });
  }
  return makeEnvironmentProviders(providers);
}

/** Adds metadata maps (e.g. from a feature's routes). */
/**
 * Gives a route or component its own {@link ValidationService}, for the scope of its unit of work: the same metadata and
 * options as the parent's, and its own entity store. The forms in it validate in that store: `store(type)` and
 * `unique` see the entities, and the fields re-validate when they change. Without a store here, set it once known,
 * with `inject(ValidationService).setEntityStore(store)`.
 *
 * @example
 * { path: 'orders', component: OrdersComponent, providers: [OrdersUnitOfWork, provideValidationScope(() => inject(OrdersUnitOfWork).entityStore)] }
 */
export function provideValidationScope(entityStore?: () => EntityStore | undefined): Provider[] {
  return [
    { provide: ValidationService, useFactory: () => inject(ValidationService, { skipSelf: true }).createScope(entityStore?.()) },
    { provide: FormValidators, useFactory: () => new FormValidators(inject(ValidationService)) },
  ];
}

/** The options of {@link provideErrorVisibility}. */
export interface ProvideErrorVisibilityOptions extends ErrorVisibilityOptions {
  /**
   * Also report every result of the continuous validation of the scope's entity store ({@link ErrorVisibility.watch}),
   * so errors shown outside the forms, such as a rule about the whole model in a message of its own, have a baseline
   * even when no form validates their model. Default false.
   */
  watchEntityStore?: boolean;
}

/**
 * Provides an {@link ErrorVisibility}, usually for one screen: put it in a component's `providers`. The
 * template-driven-forms directives inside then report validations and touches to it, and offer the errors to show
 * (`#city="validationField"`, `city.shownErrors()`). Call `inject(ErrorVisibility).revealAll()` on a save attempt.
 *
 * @example
 * providers: [provideValidationScope(), provideErrorVisibility({ isNew: breezeIsNew })]
 */
export function provideErrorVisibility(options: ProvideErrorVisibilityOptions | (() => ProvideErrorVisibilityOptions) = {}): Provider {
  return {
    provide: ErrorVisibility,
    useFactory: () => {
      const { watchEntityStore, ...rest } = typeof options === 'function' ? options() : options;
      const visibility = new ErrorVisibility(rest);
      if (watchEntityStore) {
        const subscription = visibility.watch(inject(ValidationService).validateEntityStore());
        inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
      }
      return visibility;
    },
  };
}

const visibilityVersions = new WeakMap<ErrorVisibility, Signal<number>>();

/** A signal of the visibility's {@link ErrorVisibility.version}: it changes whenever what the visibility shows can. */
export function visibilityVersion(visibility: ErrorVisibility): Signal<number> {
  let version = visibilityVersions.get(visibility);
  if (!version) {
    const counter = signal(visibility.version);
    // The visibility can change while Angular evaluates a computed (a validator reports a validation), so outside it.
    visibility.changes$.subscribe(() => untracked(() => counter.set(visibility.version)));
    version = counter.asReadonly();
    visibilityVersions.set(visibility, version);
  }
  return version;
}

/**
 * Reads a signal that changes with the visibility's state, so a template or `computed` that calls this follows it.
 * {@link injectErrorVisibility} does this for you.
 */
export function trackVisibility(visibility: ErrorVisibility): void {
  visibilityVersion(visibility)();
}

/**
 * The provided {@link ErrorVisibility}, for signals: {@link shown} and {@link isShown} read its version, so a
 * `computed` or template that calls them follows touches, validations and `revealAll()`. Without a visibility, every
 * error shows.
 */
export interface ErrorVisibilitySignals {
  /** The visibility, or null when none is provided. */
  readonly visibility: ErrorVisibility | null;
  /** A number that changes whenever what the visibility shows can change; 0 without one. */
  readonly version: Signal<number>;
  /** The errors of `errors`, about `model`, to show. Reactive. */
  shown<T extends ValidationError>(model: unknown, errors: readonly T[]): T[];
  /** Whether to show `error`, an error about `model`. Reactive. */
  isShown(model: unknown, error: ValidationError): boolean;
  /** Shows every error, as after a save attempt ({@link ErrorVisibility.revealAll}). */
  revealAll(): void;
  /** Records that the user touched a property of a model ({@link ErrorVisibility.markTouched}). */
  markTouched(model: unknown, propertyName: string): void;
}

const noVersion: Signal<number> = computed(() => 0);

/**
 * The provided {@link ErrorVisibility} wrapped for signals ({@link ErrorVisibilitySignals}), for errors shown outside a
 * field, such as a rule about the whole model from entity store validation. Must be called in an injection context,
 * or pass the `visibility` to wrap.
 *
 * @example
 * private readonly visibility = injectErrorVisibility();
 * readonly shownErrors = computed(() => this.visibility.shown(this.resource(), this.resourceErrors()));
 */
export function injectErrorVisibility(visibility?: ErrorVisibility | null): ErrorVisibilitySignals {
  const used = visibility !== undefined ? visibility : inject(ErrorVisibility, { optional: true });
  if (!used) {
    return {
      visibility: null,
      version: noVersion,
      shown: (_model, errors) => [...errors],
      isShown: () => true,
      revealAll: () => {},
      markTouched: () => {},
    };
  }
  const version = visibilityVersion(used);
  return {
    visibility: used,
    version,
    shown: (model, errors) => {
      version();
      return used.shown(model, errors);
    },
    isShown: (model, error) => {
      version();
      return used.isShown(model, error);
    },
    revealAll: () => used.revealAll(),
    markTouched: (model, propertyName) => used.markTouched(model, propertyName),
  };
}

/** Registers validation metadata, in addition to the `metadata` of {@link provideValidation}. */
export function provideValidationMetadata(...metadata: ModelValidationMetadataLike[]): Provider[] {
  return metadata.map((m) => ({ provide: VALIDATION_METADATA, useValue: m, multi: true }));
}

/** Registers validator factories. */
export function provideValidators(...factories: ValidatorFactory[]): Provider[] {
  return factories.map((f) => ({ provide: VALIDATOR_FACTORY, useValue: f, multi: true }));
}

/**
 * Registers a validator factory created by a function that can `inject()` services.
 * @example provideValidatorFactory(() => { const api = inject(CustomerApi); return asyncValidator('customerExists', v => api.exists(v)); })
 */
export function provideValidatorFactory(factory: () => ValidatorFactory): Provider {
  return { provide: VALIDATOR_FACTORY, useFactory: factory, multi: true };
}

/**
 * Registers a context provider created by a function that can `inject()` services.
 * @example provideValidatorContext(() => { const session = inject(Session); return { contextFn: () => ({ user: session.user }) }; })
 */
export function provideValidatorContext(factory: () => ValidatorContextProvider): Provider {
  return { provide: VALIDATOR_CONTEXT_PROVIDER, useFactory: factory, multi: true };
}

/** Registers model type resolvers, such as `breezeModelType`. */
export function provideModelTypeResolvers(...resolvers: ModelTypeResolver[]): Provider[] {
  return resolvers.map((r) => ({ provide: VALIDATION_MODEL_TYPE_RESOLVER, useValue: r, multi: true }));
}

/**
 * Registers rule sources. Pass a function to create one that can `inject()` services.
 * @example provideRuleSources(() => breezeRuleSource(inject(EntityManagerProvider).metadataStore))
 */
export function provideRuleSources(...sources: (RuleSource | (() => RuleSource))[]): Provider[] {
  return sources.map((source) =>
    typeof source === 'function'
      ? { provide: VALIDATION_RULE_SOURCE, useFactory: source, multi: true }
      : { provide: VALIDATION_RULE_SOURCE, useValue: source, multi: true },
  );
}

/** Makes trusted functions/values available to expressions. */
export function provideExpressionScope(scope: Record<string, unknown> | (() => Record<string, unknown>)): Provider {
  return typeof scope === 'function'
    ? { provide: VALIDATION_EXPRESSION_SCOPE, useFactory: scope, multi: true }
    : { provide: VALIDATION_EXPRESSION_SCOPE, useValue: scope, multi: true };
}

/**
 * Signal of the synchronous validation errors of a model. Must be called in an injection context.
 * Re-validates when `model` (or any signal read by it) changes. For objects mutated in place (e.g. Breeze
 * entities) read a change-tracking signal inside `model`.
 */
export function validationErrors(model: () => unknown, modelType: string | (() => string), options?: ValidationOptions): Signal<ValidationError[]> {
  const service = inject(ValidationService);
  return computed(() => service.validateModelSync(model(), typeof modelType === 'function' ? modelType() : modelType, options));
}

/**
 * Signal of sync + async validation state (`{ errors, pending }`). Must be called in an injection context.
 * Async validation restarts (and the previous run is cancelled) whenever `model` changes.
 */
export function validationState(model: Signal<unknown>, modelType: string, options?: ValidationOptions): Signal<ModelValidationState> {
  const service = inject(ValidationService);
  const state$ = toObservable(model).pipe(switchMap((m) => service.validate(m, modelType, options)));
  return toSignal(state$, { initialValue: { errors: [], pending: true } }) as Signal<ModelValidationState>;
}

/**
 * An {@link EntityStore} over signals: re-validates whenever a signal read by `entities` changes. Must be called in
 * an injection context, or pass an `injector`.
 *
 * @example
 * readonly orders = signal<Order[]>([]);
 * readonly result = toSignal(inject(ValidationService).validateEntityStore(
 *   signalEntityStore(() => this.orders().map((entity) => ({ entityType: 'Order', entity })))));
 */
export function signalEntityStore(
  entities: () => readonly EntityInfo[],
  options: { injector?: Injector; getEntities?: StoreQuery } = {},
): NotifyingEntityStore {
  const source = computed(entities);
  let read: readonly EntityInfo[] | undefined;
  return createEntityStore({
    entities: () => (read = untracked(source)),
    // toObservable emits the current value from an effect; skip values the service has already read.
    changes: toObservable(source, { injector: options.injector }).pipe(filter((value) => value !== read)),
    getEntities: options.getEntities,
  });
}

/** Shorthand for `inject(ValidationService)`. */
export function injectValidationService(): ValidationService {
  return inject(ValidationService);
}

/** Shorthand for `inject(FormValidators)`. */
export function injectFormValidators(): FormValidators {
  return inject(FormValidators);
}

/**
 * Which rules a reactive form or control runs: a rule group, or a group and a rule filter. A string is a group.
 * Without either, all rules run.
 */
export type FormRules =
  | string
  | {
      /** Only the rules of this group run. Default: all rules. */
      group?: string;
      /** Decides which rules run, within the group if there is one. Default: all rules. */
      ruleFilter?: RuleFilter;
    };

/** The group and rule filter of {@link FormRules}. */
function formRulesOf(rules: FormRules | undefined): { group?: string; ruleFilter?: RuleFilter } {
  return typeof rules === 'string' ? { group: rules } : { group: rules?.group, ruleFilter: rules?.ruleFilter };
}

/** The rules a form runs: its group's (all without one), narrowed by its rule filter. */
function filterOf(rules: { group?: string; ruleFilter?: RuleFilter }): RuleFilter {
  return bothFilters(inGroup(rules.group), rules.ruleFilter);
}

/**
 * The async rules about a property: its own, and model-level ones that name it. A control's async validator runs only
 * these; Angular runs the sync ones through the sync validator.
 */
function asyncRulesAbout(propertyName: string, ruleFilter: RuleFilter): RuleFilter {
  return (rule) => {
    const { property } = rule;
    return rule.async && ruleFilter(rule) && (property ? property.propertyName === propertyName : !!rule.propertyNames?.includes(propertyName));
  };
}

function errorsToMap(errors: readonly ValidationError[]): ValidationErrors | null {
  if (errors.length === 0) {
    return null;
  }
  return errors.reduce<ValidationErrors>((acc, e) => {
    acc[e.key] = e;
    return acc;
  }, {});
}

/** A view of `model` with the given property values; other properties (incl. accessors) come from the model. */
function withValues(model: unknown, values: readonly (readonly [string, unknown])[]): unknown {
  const view = Object.create((model ?? {}) as object);
  for (const [propertyName, value] of values) {
    Object.defineProperty(view, propertyName, { value, enumerable: true, configurable: true, writable: true });
  }
  return view;
}

function sameValues(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/** What a {@link FormModelValidation} validates: the model and its type, and the group, rule filter and context to use. */
export interface FormModelTarget {
  /** The model and its model type. */
  info: EntityInfo;
  /** Only the rules of this group run. Default: all rules. */
  group?: string;
  /** Decides which rules run, within the group if there is one. Default: all rules. */
  ruleFilter?: RuleFilter;
  /** Values merged into every validator's context. */
  context?: GlobalValidationContext;
}

/**
 * Validates one model for all the form controls bound to it. Every control's errors come from one validation of the
 * whole model, with each control's current value in place of its property, so:
 *
 * - a control shows the errors of its property's rules, and of model-level rules that name the property
 *   (`propertyNames`), such as a "start before end" rule on both dates;
 * - a change in one control re-validates all the others, because a value can break or fix another field's rule, or
 *   change a condition;
 * - a change made elsewhere re-validates them all too: a change of the service's entity store (the model changed in
 *   code, or an entity a rule reads), or a call to {@link revalidate}. The same store gives the rules `store(type)`.
 *
 * Errors about the model as a whole (no `propertyNames`) are in {@link modelErrors}. The template-driven-forms
 * directives create one per form; {@link FormValidators.validateFormGroup} creates one for a reactive form group.
 *
 * With an {@link ErrorVisibility}, it reports each validation and each touch of a control (edited, or left) to it, and
 * {@link shownErrorsAbout} gives the errors to show. The controls' own `errors` stay complete, so the form is as valid
 * or invalid as before.
 */
export class FormModelValidation {
  private readonly controls = new Map<AbstractControl, { propertyName: string; subscription: Subscription }>();
  private last?: { values: readonly unknown[]; errors: ValidationError[] };
  private refreshing = false;
  private storeChanges?: Subscription;
  private readonly state = signal<readonly ValidationError[]>([]);
  /** The model the controls' touched and dirty flags belong to: see {@link followModel}. */
  private model?: unknown;
  /** True while {@link followModel} clears the flags: the events that emits are not touches. */
  private clearingFlags = false;

  /** All errors of the latest validation. */
  readonly errors: Signal<readonly ValidationError[]> = this.state.asReadonly();
  /** Errors about the model as a whole: model-level rules that name no properties. */
  readonly modelErrors: Signal<readonly ValidationError[]> = computed(() => this.state().filter((e) => e.propertyNames.length === 0));

  /** Errors to show about the model as a whole: {@link modelErrors}, without those an {@link ErrorVisibility} hides. */
  readonly shownModelErrors: Signal<readonly ValidationError[]> = computed(() => this.shownErrorsAbout());

  /**
   * Usually created by {@link FormValidators.validateFormGroup} or a directive. `target` returns what to validate, or
   * null for nothing; `onRefresh` runs after the errors were updated.
   */
  constructor(
    private readonly validationService: ValidationService,
    private readonly target: () => FormModelTarget | null,
    private readonly onRefresh?: () => void,
    private readonly visibility?: ErrorVisibility | null,
  ) {}

  /** Adds a control bound to `propertyName`; its value takes the property's place in the validation. */
  register(control: AbstractControl, propertyName: string): void {
    const entry = this.controls.get(control);
    if (entry) {
      if (entry.propertyName !== propertyName) {
        entry.propertyName = propertyName;
        this.last = undefined;
      }
      return;
    }
    const subscription = control.valueChanges.subscribe(() => this.refresh(control));
    if (this.visibility) {
      // Angular 18+ reports touches as events; before that, only value changes are observable.
      const events = (control as { events?: Observable<unknown> }).events ?? control.valueChanges;
      subscription.add(events.subscribe(() => this.reportTouch(control)));
    }
    this.controls.set(control, { propertyName, subscription });
    this.last = undefined;
  }

  /**
   * Records that the user touched `propertyName`, for {@link ErrorVisibility}: for a field whose control Angular does
   * not mark as touched or dirty itself.
   */
  markTouched(propertyName: string): void {
    this.visibility?.markTouched(this.target()?.info.entity, propertyName);
  }

  /** The errors of the latest validation about `propertyName`; without a name, those about the model as a whole. */
  errorsAbout(propertyName?: string): readonly ValidationError[] {
    return this.state().filter((e) => (propertyName === undefined ? e.propertyNames.length === 0 : e.isFor(propertyName)));
  }

  /** {@link errorsAbout}, without the errors an {@link ErrorVisibility} hides. Reactive: call it in a template or `computed`. */
  shownErrorsAbout(propertyName?: string): readonly ValidationError[] {
    const errors = this.errorsAbout(propertyName);
    if (!this.visibility) {
      return errors;
    }
    trackVisibility(this.visibility);
    return this.visibility.shown(this.target()?.info.entity, errors);
  }

  private reportTouch(control: AbstractControl): void {
    this.followModel();
    if (this.clearingFlags) {
      return; // followModel's own clearing: not the user
    }
    const entry = this.controls.get(control);
    if (entry && (control.dirty || control.touched)) {
      this.markTouched(entry.propertyName);
    }
  }

  /** Removes a control: its value no longer takes part in the validation. */
  unregister(control: AbstractControl): void {
    this.controls.get(control)?.subscription.unsubscribe();
    if (this.controls.delete(control)) {
      this.last = undefined;
    }
  }

  /** The errors for a control, as Angular wants them: keyed by error key. Registers the control. */
  errorsFor(control: AbstractControl, propertyName: string): ValidationErrors | null {
    this.register(control, propertyName);
    return errorsToMap(this.validate(control).filter((e) => e.isFor(propertyName)));
  }

  /**
   * The async errors for a control, as Angular's async validators want them: the async rules about its property, run
   * (after `debounceMs`) on the model with all the controls' current values, as {@link errorsFor} runs the sync ones.
   * Emits null at once when the property has no async rules. Registers the control.
   */
  asyncErrorsFor(control: AbstractControl, propertyName: string, debounceMs = 300): Observable<ValidationErrors | null> {
    this.register(control, propertyName);
    const target = this.target();
    if (!target || target.info.entity == null) {
      return of(null);
    }
    const { info, context } = target;
    const asyncRules = asyncRulesAbout(propertyName, filterOf(target));
    if (!this.validationService.hasAsyncValidators(info.entityType, asyncRules)) {
      return of(null);
    }
    const model = withValues(info.entity, this.entries(control));
    return timer(debounceMs).pipe(
      switchMap(() =>
        this.validationService.validateModelAsync(model, info.entityType, {
          ruleFilter: asyncRules,
          context: { ...context, originalModel: info.entity },
        }),
      ),
      map((errors) => errorsToMap(errors.filter((e) => e.isFor(propertyName)))),
    );
  }

  /**
   * Validates the model with the controls' current values (once per change of the model or a value). When several
   * controls edit the same property, `control`'s value is the one used.
   */
  validate(control?: AbstractControl): ValidationError[] {
    this.followModel();
    const target = this.target();
    if (!target || target.info.entity == null) {
      return [];
    }
    const { info, group, ruleFilter, context } = target;
    this.watch();
    const entries = this.entries(control);
    const values = [info.entity, info.entityType, group, ruleFilter, context, ...entries.flat()];
    if (this.last && sameValues(this.last.values, values)) {
      return this.last.errors;
    }
    const errors = this.validationService.validateModelSync(withValues(info.entity, entries), info.entityType, {
      ruleFilter: filterOf(target),
      context: { ...context, originalModel: info.entity },
    });
    this.last = { values, errors };
    untracked(() => {
      this.state.set(errors);
      this.observeModel(target);
    });
    return errors;
  }

  /**
   * Reports the errors of the model itself to the visibility, not those of the controls' view of it: right after the
   * form switches to another model, the controls still hold the old one's values, and those must not become the new
   * model's baseline. Errors the controls' values cause are then new to the visibility, so they show, as they should.
   */
  private observeModel(target: FormModelTarget): void {
    if (!this.visibility) {
      return;
    }
    const { info, context } = target;
    const errors = this.validationService.validateModelSync(info.entity, info.entityType, {
      ruleFilter: filterOf(target),
      context: { ...context, originalModel: info.entity },
    });
    this.visibility.observe(info.entity, errors);
  }

  /**
   * Clears the controls' touched and dirty flags when the form has moved on to another model, before anything reads
   * them. Angular keeps them when `[validationModel]` changes, and writing the new model's values into the controls
   * emits events: a field the user had left on the record shown before then counted as touched on the new one, and a
   * new record showed that field's error at once. Models are told apart by identity, as {@link ErrorVisibility} tells
   * them apart; a target that returns a new object for every validation would reset the flags every time.
   */
  private followModel(): void {
    const entity = this.target()?.info.entity;
    if (entity === this.model) {
      return;
    }
    const previous = this.model;
    this.model = entity;
    if (previous === undefined) {
      return; // the form's first model: nothing to carry over
    }
    // Clearing a flag emits an event, and reportTouch listens to those. A control the user had typed into is still
    // dirty when its untouched event comes, and would count as touched on the new model, which then showed that
    // field's error at once. The events still go out, for anything else that follows the controls.
    this.clearingFlags = true;
    try {
      for (const control of this.controls.keys()) {
        control.markAsUntouched();
        control.markAsPristine();
      }
    } finally {
      this.clearingFlags = false;
    }
  }

  /** Re-validates every control, e.g. after the model changed in a way nothing reported. */
  revalidate(): void {
    this.last = undefined;
    this.validate();
    this.refresh();
  }

  /** Stops watching the model and releases the controls. */
  dispose(): void {
    for (const control of [...this.controls.keys()]) {
      this.unregister(control);
    }
    this.storeChanges?.unsubscribe();
    this.storeChanges = undefined;
  }

  /** `[propertyName, value]` of every control, `control`'s last so its value wins for a property edited twice. */
  private entries(control?: AbstractControl): (readonly [string, unknown])[] {
    const ordered = [...this.controls.entries()];
    const own = control ? ordered.findIndex(([c]) => c === control) : -1;
    if (own >= 0) {
      ordered.push(...ordered.splice(own, 1));
    }
    return ordered.map(([c, { propertyName }]) => [propertyName, c.value] as const);
  }

  /** Updates every control except the one that just changed (it has already validated). */
  private refresh(except?: AbstractControl): void {
    if (this.refreshing) {
      return;
    }
    this.refreshing = true;
    try {
      for (const control of this.controls.keys()) {
        if (control !== except) {
          control.updateValueAndValidity();
        }
      }
    } finally {
      this.refreshing = false;
    }
    this.onRefresh?.();
  }

  /** Re-validates when the service's entity store changes. */
  private watch(): void {
    this.storeChanges ??= this.validationService.entityStoreChanged$.subscribe(() => this.revalidate());
  }
}

/**
 * Bridges metadata validation to Angular reactive forms. A control's errors are the {@link ValidationError}s
 * of the model's property, keyed by error key (`control.errors['required_email'].errorMessage`).
 */
export class FormValidators {
  /** Created by {@link provideValidation}. Get it with {@link injectFormValidators}. */
  constructor(private readonly validationService: ValidationService) {}

  /**
   * Validates a reactive form group against a model, all controls together, as the template-driven-forms directives
   * do: each control's errors come from validating the model with all the group's current values, so a rule spanning
   * properties updates every field it names, and a change in one control re-validates the others. Control names are
   * property names. Returns the {@link FormModelValidation} (model-level errors, `revalidate`, `dispose`).
   *
   * Async rules about a control's property run as its async validator, debounced, on the model with all the group's
   * current values too ({@link FormModelValidation.asyncErrorsFor}). Angular runs them once the control's sync rules
   * pass, and again when another control changes, as it re-checks the others.
   *
   * `rules` picks the rules that run: a group, or `{ group, ruleFilter }`. Default: all rules.
   */
  validateFormGroup(
    formGroup: FormGroup,
    modelInfoFn: () => EntityInfo,
    rules?: FormRules,
    context?: GlobalValidationContext,
    visibility?: ErrorVisibility | null,
  ): FormModelValidation {
    const selected = formRulesOf(rules);
    const validation = new FormModelValidation(this.validationService, () => ({ info: modelInfoFn(), ...selected, context }), undefined, visibility);
    for (const [propertyName, control] of Object.entries(formGroup.controls)) {
      validation.register(control, propertyName);
      control.addValidators((c) => validation.errorsFor(c, propertyName));
      control.addAsyncValidators((c) => validation.asyncErrorsFor(c, propertyName));
    }
    for (const control of Object.values(formGroup.controls)) {
      control.updateValueAndValidity();
    }
    return validation;
  }

  /**
   * `[value, syncValidators, asyncValidators]` tuple for `FormBuilder.group`. `rules` picks the rules that run: a
   * group, or `{ group, ruleFilter }`. Default: all rules.
   */
  formControl(value: unknown, modelInfoFn: () => EntityInfo, propertyName: string, rules?: FormRules, context?: GlobalValidationContext): [unknown, ValidatorFn[], AsyncValidatorFn[]] {
    return [
      value,
      [this.createSyncValidatorFn(modelInfoFn, propertyName, rules, context)],
      [this.createAsyncValidatorFn(modelInfoFn, propertyName, rules, context)],
    ];
  }

  /**
   * Sync ValidatorFn for one control: validates the whole model with the control's value in place of the property,
   * and reports the errors about the property, model-level rules naming it included. For a group of controls that
   * depend on each other, use {@link validateFormGroup}.
   */
  createSyncValidatorFn(modelInfoFn: () => EntityInfo, propertyName: string, rules?: FormRules, context?: GlobalValidationContext): ValidatorFn {
    const ruleFilter = filterOf(formRulesOf(rules));
    return (control: AbstractControl): ValidationErrors | null => {
      const { entity, entityType } = modelInfoFn();
      const errors = this.validationService.validateModelSync(withValues(entity, [[propertyName, control.value]]), entityType, {
        ruleFilter,
        context: { ...context, originalModel: entity },
      });
      return errorsToMap(errors.filter((e) => e.isFor(propertyName)));
    };
  }

  /** Async ValidatorFn for a property (debounced): the async rules about the property. Returns null at once when there are none. */
  createAsyncValidatorFn(
    modelInfoFn: () => EntityInfo,
    propertyName: string,
    rules?: FormRules,
    context?: GlobalValidationContext,
    debounceMs = 300,
  ): AsyncValidatorFn {
    const asyncRules = asyncRulesAbout(propertyName, filterOf(formRulesOf(rules)));
    return (control: AbstractControl): Observable<ValidationErrors | null> => {
      const { entity, entityType } = modelInfoFn();
      if (!this.validationService.hasAsyncValidators(entityType, asyncRules)) {
        return of(null);
      }
      return timer(debounceMs).pipe(
        switchMap(() =>
          this.validationService.validateModelAsync(withValues(entity, [[propertyName, control.value]]), entityType, {
            ruleFilter: asyncRules,
            context: { ...context, originalModel: entity },
          }),
        ),
        map((errors) => errorsToMap(errors.filter((e) => e.isFor(propertyName)))),
      );
    };
  }
}


// ---------------------------------------------------------------------------------------------------------------------
// Template-driven forms
//
// The library is compiled with plain tsc (no Angular compiler), so the directives below carry hand-written partial
// declarations (`ɵfac`/`ɵdir`), the same format ng-packagr publishes. The Angular CLI links them at build time; in JIT
// the compiler does it at runtime. The typed static fields are what the Angular compiler reads from the .d.ts. The linker parses
// the declarations statically, so they must stay literals (no helper calls for inputs). The casts
// only satisfy the facade typings, which omit `minVersion`; the emitted JS is the plain literal call the linker expects.

/**
 * Sets the model, model type, group, rule filter and context for every `ngModel` in a template-driven form, so the fields
 * don't have to repeat them, and validates the model once for all of them ({@link FormModelValidation}): a change in
 * one field re-validates the others. Any element with `ngForm` can be one, such as one card of a list.
 *
 * ```html
 * <form [validationModel]="customer" #form="validationForm">
 *   <input name="email" [(ngModel)]="customer.email" #email="ngModel" />
 *   @for (e of form.modelErrors(); track e.key) { <small>{{ e.errorMessage }}</small> }
 * </form>
 * ```
 */
export class ValidationFormDirective implements OnChanges {
  /** The model the form edits. */
  readonly validationModel = input<unknown>();
  /** The model type. Optional when a model type resolver (such as `breezeModelType`) recognizes the model. */
  readonly validationModelType = input<string>();
  /** Rule group; only the rules of that group run. Default: all rules. */
  readonly validationGroup = input<string>();
  /** Decides which rules run, within the group if there is one. Default: all rules. */
  readonly validationRuleFilter = input<RuleFilter>();
  /** Extra context passed to the validators. */
  readonly validationContext = input<GlobalValidationContext>();

  private readonly validationService = inject(ValidationService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly visibility = inject(ErrorVisibility, { optional: true });

  /** The form's validation: all its errors, the model-level ones, and `revalidate()`. */
  readonly validation = new FormModelValidation(
    this.validationService,
    () =>
      targetOf(
        this.validationService,
        this.validationModel(),
        this.validationModelType(),
        this.validationGroup(),
        this.validationRuleFilter(),
        this.validationContext(),
      ),
    () => this.changeDetector.markForCheck(),
    this.visibility,
  );
  /** All errors of the latest validation. */
  readonly errors = this.validation.errors;
  /** Errors about the model as a whole: model-level rules that name no properties. */
  readonly modelErrors = this.validation.modelErrors;
  /** {@link modelErrors}, without those an {@link ErrorVisibility} hides (all of them without one). */
  readonly shownModelErrors = this.validation.shownModelErrors;

  /** Created by Angular. */
  constructor() {
    inject(DestroyRef).onDestroy(() => this.validation.dispose());
  }

  ngOnChanges(): void {
    this.validation.revalidate();
  }

  /** Re-validates every field, e.g. after the model changed in a way nothing reported. */
  revalidate(): void {
    this.validation.revalidate();
  }

  /** @internal */
  static ɵfac: i0.ɵɵFactoryDeclaration<ValidationFormDirective, never> = i0.ɵɵngDeclareFactory({
    minVersion: '12.0.0',
    version: '17.1.0',
    ngImport: i0,
    type: ValidationFormDirective,
    deps: [],
    target: i0.ɵɵFactoryTarget.Directive,
  } as never) as never;

  /** @internal */
  static ɵdir: i0.ɵɵDirectiveDeclaration<
    ValidationFormDirective,
    'form:not([ngNoForm]),ng-form,[ngForm]',
    ['validationForm'],
    {
      validationModel: { alias: 'validationModel'; required: false; isSignal: true };
      validationModelType: { alias: 'validationModelType'; required: false; isSignal: true };
      validationGroup: { alias: 'validationGroup'; required: false; isSignal: true };
      validationRuleFilter: { alias: 'validationRuleFilter'; required: false; isSignal: true };
      validationContext: { alias: 'validationContext'; required: false; isSignal: true };
    },
    {},
    never,
    never,
    true,
    never
  > = i0.ɵɵngDeclareDirective({
    minVersion: '17.1.0',
    version: '17.1.0',
    type: ValidationFormDirective,
    isStandalone: true,
    selector: 'form:not([ngNoForm]),ng-form,[ngForm]',
    inputs: {
      validationModel: { classPropertyName: 'validationModel', publicName: 'validationModel', isSignal: true, isRequired: false, transformFunction: null },
      validationModelType: { classPropertyName: 'validationModelType', publicName: 'validationModelType', isSignal: true, isRequired: false, transformFunction: null },
      validationGroup: { classPropertyName: 'validationGroup', publicName: 'validationGroup', isSignal: true, isRequired: false, transformFunction: null },
      validationRuleFilter: {
        classPropertyName: 'validationRuleFilter',
        publicName: 'validationRuleFilter',
        isSignal: true,
        isRequired: false,
        transformFunction: null,
      },
      validationContext: { classPropertyName: 'validationContext', publicName: 'validationContext', isSignal: true, isRequired: false, transformFunction: null },
    },
    exportAs: ['validationForm'],
    usesOnChanges: true,
    ngImport: i0,
  } as never) as never;
}

/** The target of a form or field, with the model type from the inputs or the model type resolvers. */
function targetOf(
  service: ValidationService,
  model: unknown,
  modelType: string | undefined,
  group: string | undefined,
  ruleFilter: RuleFilter | undefined,
  context: GlobalValidationContext | undefined,
): FormModelTarget | null {
  if (model == null) {
    return null;
  }
  const entityType = modelType ?? service.resolveModelType(model);
  if (!entityType) {
    throw new Error('Cannot validate the form: set validationModelType, or register a model type resolver that recognizes the model.');
  }
  return { info: { entity: model, entityType }, group, ruleFilter, context };
}

/**
 * Validates an `ngModel` with the metadata rules: sync rules as an Angular validator, async rules as an async
 * validator. It applies to every `[ngModel]` once imported, and does nothing until a model is known.
 *
 * - The model, model type, group, rule filter and context come from the enclosing {@link ValidationFormDirective}. A field that
 *   sets any of them itself is validated on its own.
 * - The property defaults to the control's `name`; set `validationPropertyName` when they differ.
 * - The control's errors are those about its property: its rules, and model-level rules that name it
 *   (`propertyNames`). They are re-checked whenever another field of the form changes.
 *
 * The control's `errors` map error keys to {@link ValidationError}s:
 *
 * ```html
 * <input name="email" [(ngModel)]="customer.email" #email="ngModel" />
 * @for (e of email.errors | keyvalue; track e.key) { <small>{{ e.value.errorMessage }}</small> }
 * ```
 *
 * The directive is also exported as `validationField`, with the field's errors as signals. With an
 * {@link ErrorVisibility} provided, `shownErrors` leaves out those it hides:
 *
 * ```html
 * <input name="email" [(ngModel)]="customer.email" #email="validationField" [class.invalid]="email.hasShownErrors()" />
 * @for (e of email.shownErrors(); track e.key) { <small>{{ e.errorMessage }}</small> }
 * ```
 */
export class ValidationFieldDirective implements Validator, OnChanges {
  /** The model; defaults to the form's. */
  readonly validationModel = input<unknown>();
  /** The model type; defaults to what the model type resolvers return, then to the form's. */
  readonly validationModelType = input<string>();
  /** The property; defaults to the control's `name`. */
  readonly validationPropertyName = input<string>();
  /** Rule group; defaults to the form's. */
  readonly validationGroup = input<string>();
  /** Rule filter; defaults to the form's. */
  readonly validationRuleFilter = input<RuleFilter>();
  /** Extra context passed to the validators; defaults to the form's. */
  readonly validationContext = input<GlobalValidationContext>();
  /** The control's name (also an `NgModel` input). */
  readonly name = input<string>();

  private readonly validationService = inject(ValidationService);
  private readonly form = inject(ValidationFormDirective, { optional: true });
  private readonly visibility = inject(ErrorVisibility, { optional: true });
  private onValidatorChange?: () => void;
  private control?: AbstractControl;
  private own?: FormModelValidation;
  private registeredWith?: FormModelValidation;

  /**
   * The async half, registered as `NG_ASYNC_VALIDATORS`: the async rules about the property, on the model with all the
   * form's current values, as the sync half.
   */
  readonly asyncValidator: AsyncValidator = {
    validate: (control) => {
      const validation = this.validation();
      const propertyName = this.propertyName();
      return validation && propertyName ? validation.asyncErrorsFor(control, propertyName) : of(null);
    },
  };

  /** The errors about the field's property, from the latest validation of its model. */
  readonly errors: Signal<readonly ValidationError[]> = computed(() => {
    const validation = this.validation();
    const propertyName = this.propertyName();
    return validation && propertyName ? validation.errorsAbout(propertyName) : [];
  });
  /** {@link errors}, without those an {@link ErrorVisibility} hides (all of them without one). */
  readonly shownErrors: Signal<readonly ValidationError[]> = computed(() => {
    const validation = this.validation();
    const propertyName = this.propertyName();
    return validation && propertyName ? validation.shownErrorsAbout(propertyName) : [];
  });
  /** Whether the field has errors to show. */
  readonly hasShownErrors: Signal<boolean> = computed(() => this.shownErrors().length > 0);

  /** Created by Angular. */
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      if (this.control) {
        this.registeredWith?.unregister(this.control);
      }
      this.own?.dispose();
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (Object.values(changes).some((c) => !c.firstChange)) {
      this.own?.revalidate();
      this.onValidatorChange?.();
    }
  }

  validate(control: AbstractControl): ValidationErrors | null {
    this.control = control;
    const validation = this.validation();
    const propertyName = this.propertyName();
    if (validation !== this.registeredWith) {
      this.registeredWith?.unregister(control);
      this.registeredWith = validation;
    }
    return validation && propertyName ? validation.errorsFor(control, propertyName) : null;
  }

  /** Called by Angular's forms, with what to call when the control should be validated again. */
  registerOnValidatorChange(fn: () => void): void {
    this.onValidatorChange = fn;
  }

  private propertyName(): string | undefined {
    return this.validationPropertyName() ?? this.name();
  }

  /** The form's validation, or the field's own when it sets its model, type, group, rule filter or context itself, or has no form. */
  private validation(): FormModelValidation | undefined {
    if (!this.propertyName()) {
      return undefined;
    }
    const ownSettings =
      this.validationModel() !== undefined ||
      this.validationModelType() !== undefined ||
      this.validationGroup() !== undefined ||
      this.validationRuleFilter() !== undefined ||
      this.validationContext() !== undefined;
    if (this.form && !ownSettings) {
      return this.form.validation;
    }
    return (this.own ??= new FormModelValidation(this.validationService, () => this.target(), undefined, this.visibility));
  }

  private target(): FormModelTarget | null {
    return targetOf(
      this.validationService,
      this.validationModel() ?? this.form?.validationModel(),
      this.validationModelType() ?? (this.validationModel() !== undefined ? undefined : this.form?.validationModelType()),
      this.validationGroup() ?? this.form?.validationGroup(),
      this.validationRuleFilter() ?? this.form?.validationRuleFilter(),
      this.validationContext() ?? this.form?.validationContext(),
    );
  }

  /** @internal */
  static ɵfac: i0.ɵɵFactoryDeclaration<ValidationFieldDirective, never> = i0.ɵɵngDeclareFactory({
    minVersion: '12.0.0',
    version: '17.1.0',
    ngImport: i0,
    type: ValidationFieldDirective,
    deps: [],
    target: i0.ɵɵFactoryTarget.Directive,
  } as never) as never;

  /** @internal */
  static ɵdir: i0.ɵɵDirectiveDeclaration<
    ValidationFieldDirective,
    '[ngModel]:not([formControlName]):not([formControl])',
    ['validationField'],
    {
      validationModel: { alias: 'validationModel'; required: false; isSignal: true };
      validationModelType: { alias: 'validationModelType'; required: false; isSignal: true };
      validationPropertyName: { alias: 'validationPropertyName'; required: false; isSignal: true };
      validationGroup: { alias: 'validationGroup'; required: false; isSignal: true };
      validationRuleFilter: { alias: 'validationRuleFilter'; required: false; isSignal: true };
      validationContext: { alias: 'validationContext'; required: false; isSignal: true };
      name: { alias: 'name'; required: false; isSignal: true };
    },
    {},
    never,
    never,
    true,
    never
  > = i0.ɵɵngDeclareDirective({
    minVersion: '17.1.0',
    version: '17.1.0',
    type: ValidationFieldDirective,
    isStandalone: true,
    selector: '[ngModel]:not([formControlName]):not([formControl])',
    inputs: {
      validationModel: { classPropertyName: 'validationModel', publicName: 'validationModel', isSignal: true, isRequired: false, transformFunction: null },
      validationModelType: { classPropertyName: 'validationModelType', publicName: 'validationModelType', isSignal: true, isRequired: false, transformFunction: null },
      validationPropertyName: { classPropertyName: 'validationPropertyName', publicName: 'validationPropertyName', isSignal: true, isRequired: false, transformFunction: null },
      validationGroup: { classPropertyName: 'validationGroup', publicName: 'validationGroup', isSignal: true, isRequired: false, transformFunction: null },
      validationRuleFilter: {
        classPropertyName: 'validationRuleFilter',
        publicName: 'validationRuleFilter',
        isSignal: true,
        isRequired: false,
        transformFunction: null,
      },
      validationContext: { classPropertyName: 'validationContext', publicName: 'validationContext', isSignal: true, isRequired: false, transformFunction: null },
      name: { classPropertyName: 'name', publicName: 'name', isSignal: true, isRequired: false, transformFunction: null },
    },
    providers: [
      { provide: NG_VALIDATORS, useExisting: ValidationFieldDirective, multi: true },
      { provide: NG_ASYNC_VALIDATORS, useFactory: () => inject(ValidationFieldDirective).asyncValidator, multi: true },
    ],
    exportAs: ['validationField'],
    usesOnChanges: true,
    ngImport: i0,
  } as never) as never;
}

/**
 * Sets `aria-invalid="true"` on a field while it has errors to show ({@link ValidationFieldDirective.hasShownErrors}),
 * so screen readers announce what the user sees. Add `validationAriaInvalid` to the field:
 *
 * ```html
 * <input name="city" [(ngModel)]="booking.city" validationAriaInvalid />
 * ```
 */
export class ValidationAriaInvalidDirective {
  /** The field's validation, on the same element. */
  readonly field = inject(ValidationFieldDirective, { self: true });

  /** @internal */
  static ɵfac: i0.ɵɵFactoryDeclaration<ValidationAriaInvalidDirective, never> = i0.ɵɵngDeclareFactory({
    minVersion: '12.0.0',
    version: '17.1.0',
    ngImport: i0,
    type: ValidationAriaInvalidDirective,
    deps: [],
    target: i0.ɵɵFactoryTarget.Directive,
  } as never) as never;

  /** @internal */
  static ɵdir: i0.ɵɵDirectiveDeclaration<
    ValidationAriaInvalidDirective,
    '[ngModel][validationAriaInvalid]:not([formControlName]):not([formControl])',
    never,
    {},
    {},
    never,
    never,
    true,
    never
  > = i0.ɵɵngDeclareDirective({
    minVersion: '14.0.0',
    version: '17.1.0',
    type: ValidationAriaInvalidDirective,
    isStandalone: true,
    selector: '[ngModel][validationAriaInvalid]:not([formControlName]):not([formControl])',
    host: { properties: { 'attr.aria-invalid': 'field.hasShownErrors() ? "true" : null' } },
    ngImport: i0,
  } as never) as never;
}

/**
 * The template-driven-forms directives. Import them next to `FormsModule`:
 * `imports: [FormsModule, ValidationFormsDirectives]`.
 */
export const ValidationFormsDirectives = [ValidationFormDirective, ValidationFieldDirective, ValidationAriaInvalidDirective] as const;
