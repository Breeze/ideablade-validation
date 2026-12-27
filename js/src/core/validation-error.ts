import type { ValidationContext, ValidatorFunctionContext } from './context.js';
import type { RuleInfo } from './metadata.js';
import type { Validator } from './validator.js';

/** Message used when a validator has no message template. */
export const GENERIC_ERROR_MESSAGE = 'Invalid value';

/** Replaces `%path.to.value%` placeholders in a template with values from the context. */
export function formatMessage(template: string | undefined, context: Record<string, unknown>): string {
  if (!template) {
    return GENERIC_ERROR_MESSAGE;
  }
  return template.replace(/%([\w.]+)%/g, (_match, path: string) => {
    const value = getPath(context, path);
    return value == null ? '' : String(value);
  });
}

/** Reads a dotted path (`a.b.c`) from an object. Returns undefined for missing segments. */
export function getPath(obj: unknown, path: string): unknown {
  let current: unknown = obj;
  for (const segment of path.split('.')) {
    if (current == null) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** A single validation failure. */
export class ValidationError {
  /** Validators create errors with `ValidatorBase.createError`, which works out the key. */
  constructor(
    /**
     * `name[_group]_propertyName` for a property rule (`required_firstName`), `name[_group][_id]` for a model-level rule
     * (`expression_END_AFTER_START`; just `expression` without an id). Unique per rule on a model, except for model-level
     * rules without an id, or property rules on one property, that share a validator name and group: tell those apart by
     * {@link id}.
     */
    readonly key: string,
    /** Everything the rule ran with: the model, the property, the value, and the validator's settings. */
    readonly context: ValidatorFunctionContext,
    /** The validator that reported the error. */
    readonly validator: Validator,
  ) {}

  /** Stable identifier from the metadata (`id`), or the key if no id was configured. */
  get id(): string {
    return this.validator.rule?.id ?? this.key;
  }

  /**
   * The group of the rule the error came from (`{ "group": "submit", ... }` in the metadata); undefined for an
   * ungrouped rule. For filtering errors by group: `errors.filter((e) => e.group === 'submit')`.
   */
  get group(): string | undefined {
    return this.validator.group;
  }

  /**
   * The rule in the metadata the error came from, with its `id`, `group`, `validator`, `condition`, `context`, and the
   * property and model type it ran for. Undefined for a validator that was not created for a rule (one called directly).
   */
  get rule(): RuleInfo | undefined {
    return this.validator.rule;
  }

  /**
   * The properties the error is about. For a property rule, the property. For a model-level rule, the properties it
   * names (`propertyNames` in the metadata, or set by the validator), such as both dates of a "start before end"
   * rule; empty when it is about the model as a whole.
   */
  get propertyNames(): readonly string[] {
    const names = this.context.propertyNames;
    if (names?.length) {
      return names;
    }
    return this.context.propertyName ? [this.context.propertyName] : [];
  }

  /** True when the error is about `propertyName` (one of its {@link propertyNames}). */
  isFor(propertyName: string): boolean {
    return this.propertyNames.includes(propertyName);
  }

  /** The model that was validated. */
  get model(): unknown {
    return this.context.model;
  }

  /** The model type of {@link model}. */
  get modelType(): string {
    return this.context.modelType;
  }

  /** The value that failed validation. */
  get value(): unknown {
    return this.context.value;
  }

  /** The message, with the placeholders of its template filled in. */
  get errorMessage(): string {
    return this.getErrorMessage();
  }

  /** Formats the message template, optionally overriding the display name. */
  getErrorMessage(displayName?: string): string {
    const ctx: ValidationContext = {
      ...this.context,
      displayName: displayName || this.context.displayName || this.context.propertyName || '',
    };
    return formatMessage(ctx.messageTemplate, ctx);
  }

  /** Returns the {@link errorMessage}. */
  toString(): string {
    return this.errorMessage;
  }
}
