using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using IdeaBlade.Validation.Metadata;

namespace IdeaBlade.Validation
{
    /// <summary>Base class with key/context helpers shared by all validators.</summary>
    public abstract class ValidatorBase
    {
        /// <summary>Called by the subclasses.</summary>
        protected ValidatorBase(string name, string? group, ValidationContextBase? context)
        {
            Name = name;
            Group = group;
            Context = context ?? new ValidationContextBase();
        }

        /// <summary>The name the validator is registered under, which metadata refers to.</summary>
        public string Name { get; }
        /// <summary>The group of the rule; null for an ungrouped rule.</summary>
        public string? Group { get; }
        /// <summary>The validator's settings and message template, from the rule's <c>context</c>.</summary>
        public ValidationContextBase Context { get; }
        /// <summary>True for an <see cref="AsyncValidator"/>.</summary>
        public abstract bool IsAsync { get; }

        /// <summary>Set by the framework to the rule the validator was created for.</summary>
        public RuleInfo? Rule { get; set; }

        /// <summary>
        /// <c>name[_group]_propertyName</c> for a property rule; <c>name[_group][_id]</c> for a model-level rule, so model-level
        /// rules with the same validator name (several <c>expression</c> rules, say) get keys of their own when they have an <c>id</c>.
        /// </summary>
        protected string GetKey(ValidationContext? context) => ErrorKey(Name, Group, context?.PropertyName, Rule?.Id);

        /// <summary>
        /// The key of a rule's errors: <c>name[_group]_propertyName</c> for a property rule, <c>name[_group][_id]</c> for a
        /// model-level rule. A property rule's <c>id</c> is not part of it. The duplicate key check computes keys with this
        /// too, so the two cannot disagree.
        /// </summary>
        public static string ErrorKey(string name, string? group, string? propertyName, string? id)
        {
            var key = name;
            if (!string.IsNullOrEmpty(group)) key = $"{key}_{group}";
            if (!string.IsNullOrEmpty(propertyName)) key = $"{key}_{propertyName}";
            else if (!string.IsNullOrEmpty(id)) key = $"{key}_{id}";
            return key;
        }

        /// <summary>
        /// Combines the validator's own context with that of the validation, which wins, and adds the value.
        /// </summary>
        protected ValidatorFunctionContext GetValidatorFunctionContext(object? value, ValidationContext? context)
        {
            var ctx = new ValidatorFunctionContext(Context);
            if (context != null)
            {
                foreach (var kvp in context) ctx[kvp.Key] = kvp.Value;
            }
            var displayName = context?.DisplayName;
            if (string.IsNullOrEmpty(displayName)) displayName = Context.DisplayName;
            // Without a display name, a message names the property as the model does (StateId), like the data annotations.
            if (string.IsNullOrEmpty(displayName) && context?.PropertyName != null) displayName = context.ToModelName(context.PropertyName);
            ctx.DisplayName = displayName;
            ctx.Value = value;
            ctx.ValidatorName = Name;
            return ctx;
        }

        /// <summary>
        /// Creates the error for a failed check. An exception that caused it is added to the error's context.
        /// </summary>
        protected ValidationError CreateError(ValidatorFunctionContext ctx, Exception? exception = null)
        {
            if (exception != null) ctx["exception"] = exception;
            return new ValidationError(GetKey(ctx), ctx, this);
        }

        /// <summary>Returns <paramref name="context"/> (copied) with a default message template if it has none.</summary>
        protected static ValidationContextBase WithMessage(ValidationContextBase? context, string defaultTemplate)
        {
            var ctx = new ValidationContextBase(context);
            if (string.IsNullOrEmpty(ctx.MessageTemplate)) ctx.MessageTemplate = defaultTemplate;
            return ctx;
        }
    }

    /// <summary>A synchronous validator. An exception thrown by <see cref="ValidateCore"/> counts as a failure.</summary>
    public abstract class Validator : ValidatorBase
    {
        /// <summary>Called by the subclasses.</summary>
        protected Validator(string name, string? group, ValidationContextBase? context) : base(name, group, context) { }

        /// <summary>Always false.</summary>
        public sealed override bool IsAsync => false;

        /// <summary>
        /// Runs this validator and returns its errors, empty when the value is valid. By default that's one error when
        /// <see cref="ValidateCore"/> fails. A validator that reports several errors in one pass, such as
        /// <see cref="Validators.DataAnnotationsValidator"/> (one per failed attribute), overrides this.
        /// </summary>
        public virtual IReadOnlyList<ValidationError> Validate(object? value, ValidationContext? context = null)
        {
            var ctx = GetValidatorFunctionContext(value, context);
            try
            {
                return ValidateCore(value, ctx) ? Array.Empty<ValidationError>() : new[] { CreateError(ctx) };
            }
            catch (Exception e)
            {
                return new[] { CreateError(ctx, e) };
            }
        }

        /// <summary>Returns true when the value is valid.</summary>
        protected abstract bool ValidateCore(object? value, ValidatorFunctionContext context);
    }

    /// <summary>An asynchronous validator. Exceptions (other than cancellation) count as failures.</summary>
    public abstract class AsyncValidator : ValidatorBase
    {
        /// <summary>Called by the subclasses.</summary>
        protected AsyncValidator(string name, string? group, ValidationContextBase? context) : base(name, group, context) { }

        /// <summary>Always true.</summary>
        public sealed override bool IsAsync => true;

        /// <summary>
        /// Runs this validator and returns its errors, empty when the value is valid. By default that's one error when
        /// <see cref="ValidateCoreAsync"/> fails. A validator that reports several errors in one pass overrides this.
        /// </summary>
        public virtual async Task<IReadOnlyList<ValidationError>> ValidateAsync(object? value, ValidationContext? context = null, CancellationToken cancellationToken = default)
        {
            var ctx = GetValidatorFunctionContext(value, context);
            try
            {
                return await ValidateCoreAsync(value, ctx, cancellationToken).ConfigureAwait(false) ? Array.Empty<ValidationError>() : new[] { CreateError(ctx) };
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception e)
            {
                return new[] { CreateError(ctx, e) };
            }
        }

        /// <summary>Returns true when the value is valid.</summary>
        protected abstract Task<bool> ValidateCoreAsync(object? value, ValidatorFunctionContext context, CancellationToken cancellationToken);
    }

    /// <summary>Creates a validator for a group and configured context.</summary>
    public delegate ValidatorBase ValidatorFactoryFunction(string? group, ValidationContextBase? context);

    /// <summary>A named validator factory. Validators are referenced by name from the metadata.</summary>
    public sealed class ValidatorFactory
    {
        /// <summary>Creates a factory for the validator that metadata refers to by <paramref name="name"/>.</summary>
        public ValidatorFactory(string name, ValidatorFactoryFunction fn)
        {
            if (string.IsNullOrEmpty(name)) throw new ArgumentException("Validator factory needs a name", nameof(name));
            Name = name;
            Fn = fn ?? throw new ArgumentNullException(nameof(fn));
        }

        /// <summary>The name metadata refers to.</summary>
        public string Name { get; }
        /// <summary>Creates the validator for one rule, from the rule's group and context.</summary>
        public ValidatorFactoryFunction Fn { get; }

        /// <summary>Defines a synchronous validator from a predicate (true = valid).</summary>
        public static ValidatorFactory Sync(string name, Func<object?, ValidatorFunctionContext, bool> predicate, string defaultMessageTemplate = "%displayName% is invalid") =>
            new ValidatorFactory(name, (group, context) => new DelegateValidator(name, group, predicate, context, defaultMessageTemplate));

        /// <summary>Defines an asynchronous validator from a predicate (true = valid).</summary>
        public static ValidatorFactory Async(string name, Func<object?, ValidatorFunctionContext, CancellationToken, Task<bool>> predicate, string defaultMessageTemplate = "%displayName% is invalid") =>
            new ValidatorFactory(name, (group, context) => new DelegateAsyncValidator(name, group, predicate, context, defaultMessageTemplate));

        private sealed class DelegateValidator : Validator
        {
            private readonly Func<object?, ValidatorFunctionContext, bool> _predicate;

            public DelegateValidator(string name, string? group, Func<object?, ValidatorFunctionContext, bool> predicate, ValidationContextBase? context, string template)
                : base(name, group, WithMessage(context, template))
            {
                _predicate = predicate;
            }

            protected override bool ValidateCore(object? value, ValidatorFunctionContext context) => _predicate(value, context);
        }

        private sealed class DelegateAsyncValidator : AsyncValidator
        {
            private readonly Func<object?, ValidatorFunctionContext, CancellationToken, Task<bool>> _predicate;

            public DelegateAsyncValidator(string name, string? group, Func<object?, ValidatorFunctionContext, CancellationToken, Task<bool>> predicate, ValidationContextBase? context, string template)
                : base(name, group, WithMessage(context, template))
            {
                _predicate = predicate;
            }

            protected override Task<bool> ValidateCoreAsync(object? value, ValidatorFunctionContext context, CancellationToken cancellationToken) =>
                _predicate(value, context, cancellationToken);
        }
    }

    /// <summary>Supplies additional context values for a model before it is validated (current user, services, ...).</summary>
    public interface IValidatorContextProvider
    {
        /// <summary>Returns the values to add to the context for this model, or null.</summary>
        IDictionary<string, object?>? GetContext(object model, string modelType);
    }

    /// <summary>A source of entities to validate together (e.g. a save bundle).</summary>
    public interface IValidationEntityStore
    {
        /// <summary>The entities to validate.</summary>
        IReadOnlyList<object> Entities { get; }
    }

    /// <summary>Optional fast lookup of entities by model type, used for the <c>store(entityType)</c> expression function.</summary>
    public interface IValidationEntityTypeLookup
    {
        /// <summary>Returns the entities of a model type.</summary>
        IEnumerable<object> GetEntities(string entityType);
    }

    /// <summary>A simple list-backed <see cref="IValidationEntityStore"/>.</summary>
    public sealed class ValidationEntityStore : IValidationEntityStore
    {
        /// <summary>Creates a store with a copy of the given list.</summary>
        public ValidationEntityStore(IEnumerable<object> entities) { Entities = new List<object>(entities); }
        /// <summary>The entities to validate.</summary>
        public IReadOnlyList<object> Entities { get; }
    }
}
