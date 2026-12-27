/**
 * The core: the validation service, the metadata, the built-in validators and the expression language. It depends on
 * no UI framework and no data layer; those integrations have import paths of their own.
 *
 * @example
 * const service = createValidationService({ metadata: { Customer: { properties: { name: { required: true } } } } });
 * const errors = service.validateModelSync(customer, 'Customer');
 *
 * @module ideablade-validation
 */

// Core
export * from './core/context.js';
export * from './core/metadata-config.js';
export * from './core/metadata.js';
export * from './core/validation-error.js';
export * from './core/validation-service.js';
export * from './core/entity-store.js';
export * from './core/error-visibility.js';
export * from './core/validator.js';

// Validators
export * from './validators/default-validators.js';
export { resolveBound } from './validators/range-bounds.js';

// Expressions
export * from './expressions/index.js';

import { ValidationMetadata, type ValidationMetadataOptions } from './core/metadata.js';
import { ValidationService, type ValidationServiceOptions } from './core/validation-service.js';
import { defaultValidators } from './validators/default-validators.js';

/** The options of {@link createValidationService}: those of the metadata and of the service. */
export interface CreateValidationServiceOptions extends ValidationMetadataOptions, ValidationServiceOptions {
  /** Register {@link defaultValidators} in addition to `validators`. Default true. */
  includeDefaultValidators?: boolean;
}

/** Creates a {@link ValidationService} (and its {@link ValidationMetadata}) without any framework. */
export function createValidationService(options: CreateValidationServiceOptions = {}): ValidationService {
  const { includeDefaultValidators = true, validators = [], ...rest } = options;
  const metadata = new ValidationMetadata({
    ...rest,
    validators: includeDefaultValidators ? [...defaultValidators, ...validators] : validators,
  });
  return new ValidationService(metadata, rest);
}
