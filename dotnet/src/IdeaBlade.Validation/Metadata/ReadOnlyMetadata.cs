using System.Collections.Generic;

namespace IdeaBlade.Validation.Metadata
{
    // Read-only views of the metadata, for code that must only read it, such as a RuleFilter (RuleInfo). They are
    // implemented by the metadata classes themselves, so handing them out copies nothing: they stop accidental writes
    // at compile time, not a cast back to the class. They leave out what can be set or reaches it: the raw configs
    // (ValidatorMetadata.Config, the Configs lists), ModelMetadata.Owner (the whole ValidationMetadata, with
    // SetMetadata), and the validator instance. Add a member here when its class gets one a filter could need.

    /// <summary>A read-only view of <see cref="ValidatorMetadata"/>: one rule in the metadata.</summary>
    public interface IReadOnlyValidatorMetadata
    {
        /// <summary>Optional stable identifier, reported as <see cref="ValidationError.Id"/>.</summary>
        string? Id { get; }
        /// <summary>Registered validator name.</summary>
        string Name { get; }
        /// <summary>The group the rule is in, if any.</summary>
        string? Group { get; }
        /// <summary>True for an asynchronous validator.</summary>
        bool IsAsync { get; }
        /// <summary>The rule's condition expression, if any.</summary>
        string? Condition { get; }
        /// <summary>For a model-level rule: the properties its errors are about.</summary>
        IReadOnlyList<string>? PropertyNames { get; }
        /// <summary>The configured validator context (from the metadata).</summary>
        IReadOnlyDictionary<string, object?> Context { get; }
    }

    /// <summary>A read-only view of <see cref="PropertyMetadata"/>.</summary>
    public interface IReadOnlyPropertyMetadata
    {
        string PropertyName { get; }
        string? DisplayName { get; }
        /// <summary>The property whose rules this one inherits (<c>from</c>), if any.</summary>
        PropertyReference? From { get; }
        /// <summary>The property's rules, inherited ones included.</summary>
        IReadOnlyList<IReadOnlyValidatorMetadata> Validators { get; }
        /// <summary>Reads the property's value from a model.</summary>
        object? GetValue(object? model, NamingConvention? namingConvention = null);
    }

    /// <summary>A read-only view of <see cref="ModelMetadata"/>.</summary>
    public interface IReadOnlyModelMetadata
    {
        string ModelType { get; }
        /// <summary>The model type this one extends, if any.</summary>
        string? Extends { get; }
        /// <summary>The model's condition expression, if any (its own, else its parent's).</summary>
        string? Condition { get; }
        /// <summary>The model type this one extends, if any.</summary>
        IReadOnlyModelMetadata? Parent { get; }
        /// <summary>Model-level rules: the global rules (or the parent's), followed by this model's own.</summary>
        IReadOnlyList<IReadOnlyValidatorMetadata> Validators { get; }
        /// <summary>Property metadata, including inherited properties.</summary>
        IReadOnlyList<IReadOnlyPropertyMetadata> Properties { get; }
        /// <summary>The metadata of one property, or null.</summary>
        IReadOnlyPropertyMetadata? GetProperty(string propertyName);
    }
}
