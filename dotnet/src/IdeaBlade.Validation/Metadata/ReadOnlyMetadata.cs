using System.Collections.Generic;

namespace IdeaBlade.Validation.Metadata
{
    // Read-only views of the metadata, for code that must only read it, such as a RuleFilter. They are implemented by
    // the metadata classes themselves, so handing them out copies nothing: they stop accidental writes at compile time,
    // not a cast back to the class. They leave out what can be set or reaches it: the raw configs (RuleInfo.Config, the
    // Configs lists), ModelMetadata.Owner (the whole ValidationMetadata, with SetMetadata), and the validator instance
    // (RuleInfo.GetValidator). Add a member here when its class gets one a filter could need.

    /// <summary>
    /// A read-only view of <see cref="RuleInfo"/>: one rule of a model type, what a <see cref="RuleFilter"/> decides on.
    /// It is the live metadata that validation uses, not a copy.
    /// </summary>
    public interface IReadOnlyRuleInfo
    {
        /// <summary>Optional stable identifier of the rule, reported as <see cref="ValidationError.Id"/>.</summary>
        string? Id { get; }
        /// <summary>Name of the registered validator that enforces the rule.</summary>
        string Validator { get; }
        /// <summary>The group the rule is in, if any.</summary>
        string? Group { get; }
        /// <summary>True for a rule from <c>global</c> in the metadata, which every model type runs.</summary>
        bool IsGlobal { get; }
        /// <summary>True when the rule uses an asynchronous validator.</summary>
        bool IsAsync { get; }
        /// <summary>The rule's condition expression, if any.</summary>
        string? Condition { get; }
        /// <summary>For a model-level rule: the properties its errors are about.</summary>
        IReadOnlyList<string>? PropertyNames { get; }
        /// <summary>The validator's settings for this rule, and the message template (<c>context</c> in the metadata).</summary>
        IReadOnlyDictionary<string, object?> Context { get; }
        /// <summary>The property, for a property rule; null for a model-level rule.</summary>
        IReadOnlyPropertyMetadata? Property { get; }
        /// <summary>
        /// The model type being validated. Global and inherited (<c>extends</c>, <c>from</c>) rules are configured once
        /// for several model types; this is the one they run for.
        /// </summary>
        IReadOnlyModelMetadata Model { get; }
    }

    /// <summary>A read-only view of <see cref="PropertyMetadata"/>.</summary>
    public interface IReadOnlyPropertyMetadata
    {
        /// <summary>The property's name in the metadata.</summary>
        string PropertyName { get; }
        /// <summary>
        /// The name messages use for the property; null when neither the metadata nor a rule source sets one.
        /// </summary>
        string? DisplayName { get; }
        /// <summary>The property whose rules this one inherits (<c>from</c>), if any.</summary>
        PropertyReference? From { get; }
        /// <summary>The property's rules, inherited ones included.</summary>
        IReadOnlyList<IReadOnlyRuleInfo> Rules { get; }
        /// <summary>Reads the property's value from a model.</summary>
        object? GetValue(object? model, NamingConvention? namingConvention = null);
    }

    /// <summary>A read-only view of <see cref="ModelMetadata"/>.</summary>
    public interface IReadOnlyModelMetadata
    {
        /// <summary>The name of the model type.</summary>
        string ModelType { get; }
        /// <summary>The model type this one extends, if any.</summary>
        string? Extends { get; }
        /// <summary>The model's condition expression, if any (its own, else its parent's).</summary>
        string? Condition { get; }
        /// <summary>The model type this one extends, if any.</summary>
        IReadOnlyModelMetadata? Parent { get; }
        /// <summary>Model-level rules: the global rules (or the parent's), followed by this model's own.</summary>
        IReadOnlyList<IReadOnlyRuleInfo> Rules { get; }
        /// <summary>Property metadata, including inherited properties.</summary>
        IReadOnlyList<IReadOnlyPropertyMetadata> Properties { get; }
        /// <summary>The metadata of one property, or null.</summary>
        IReadOnlyPropertyMetadata? GetProperty(string propertyName);
    }
}
