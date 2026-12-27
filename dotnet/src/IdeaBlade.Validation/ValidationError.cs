using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using IdeaBlade.Validation.Expressions;
using IdeaBlade.Validation.Metadata;

namespace IdeaBlade.Validation
{
    /// <summary>A single validation failure.</summary>
    public class ValidationError
    {
        /// <summary>Message used when a validator has no message template.</summary>
        public const string GenericErrorMessage = "Invalid value";

        private static readonly Regex Placeholder = new Regex(@"%([\w.]+)%", RegexOptions.CultureInvariant);

        /// <summary>
        /// Creates an error. Validators use <c>ValidatorBase.CreateError</c>, which works out the key.
        /// </summary>
        public ValidationError(string key, ValidatorFunctionContext context, ValidatorBase validator)
        {
            Key = key;
            Context = context;
            Validator = validator;
        }

        /// <summary>
        /// <c>name[_group]_propertyName</c> for a property rule (<c>required_firstName</c>), <c>name[_group][_id]</c> for a
        /// model-level rule (<c>expression_END_AFTER_START</c>; just <c>expression</c> without an id), the same keys as on the
        /// client. Unique per rule on a model, except for model-level rules without an id, or property rules on one property,
        /// that share a validator name and group: tell those apart by <see cref="Id"/>.
        /// </summary>
        public string Key { get; }
        /// <summary>
        /// Everything the rule ran with: the model, the property, the value, and the validator's settings.
        /// </summary>
        public ValidatorFunctionContext Context { get; }
        /// <summary>The validator that reported the error.</summary>
        public ValidatorBase Validator { get; }

        /// <summary>Stable identifier from the metadata (<c>id</c>), or the key if no id was configured.</summary>
        public string Id => Validator.Rule?.Id ?? Key;
        /// <summary>
        /// The group of the rule the error came from (<c>{ "group": "submit", ... }</c> in the metadata); null for an ungrouped
        /// rule. For filtering errors by group: <c>errors.Where(e => e.Group == "submit")</c>.
        /// </summary>
        public string? Group => Validator.Group;
        /// <summary>
        /// The rule in the metadata the error came from, with its <c>Id</c>, <c>Group</c>, <c>Validator</c>, <c>Condition</c>,
        /// <c>Context</c>, and the property and model type it ran for. Null for a validator that was not created for a rule
        /// (one called directly).
        /// </summary>
        public RuleInfo? Rule => Validator.Rule;
        /// <summary>
        /// The properties the error is about, as the model names them (<c>StateId</c>; see <see cref="NamingConvention"/>).
        /// For a property rule, the property. For a model-level rule, the properties it names (<c>propertyNames</c> in the
        /// metadata, or set by the validator), such as both dates of a "start before end" rule; empty when it is about the
        /// model as a whole.
        /// </summary>
        public IReadOnlyList<string> PropertyNames => MetadataPropertyNames.Select(Context.ToModelName).ToList();

        /// <summary>The same properties as <see cref="PropertyNames"/>, as the metadata names them (<c>stateId</c>).</summary>
        public IReadOnlyList<string> MetadataPropertyNames =>
            Context.PropertyNames is { Count: > 0 } names ? names
            : Context.PropertyName != null ? new[] { Context.PropertyName }
            : Array.Empty<string>();

        /// <summary>True when the error is about <paramref name="propertyName"/>, a model property name (one of its <see cref="PropertyNames"/>).</summary>
        public bool IsFor(string propertyName) => PropertyNames.Contains(propertyName);
        /// <summary>The model that was validated.</summary>
        public object? Model => Context.Model;
        /// <summary>The model type of <see cref="Model"/>.</summary>
        public string? ModelType => Context.ModelType;
        /// <summary>The value that failed validation.</summary>
        public object? Value => Context.Value;
        /// <summary>The message, with the placeholders of its template filled in.</summary>
        public string ErrorMessage => GetErrorMessage();

        /// <summary>Formats the message template, optionally overriding the display name.</summary>
        public string GetErrorMessage(string? displayName = null)
        {
            var ctx = new ValidationContext(Context)
            {
                DisplayName = displayName ?? (string.IsNullOrEmpty(Context.DisplayName) ? (Context.PropertyName == null ? "" : Context.ToModelName(Context.PropertyName)) : Context.DisplayName),
            };
            return FormatMessage(ctx.MessageTemplate, ctx);
        }

        /// <summary>Returns the <see cref="ErrorMessage"/>.</summary>
        public override string ToString() => ErrorMessage;

        /// <summary>Replaces <c>%path.to.value%</c> placeholders with values from the context.</summary>
        public static string FormatMessage(string? template, IDictionary<string, object?> context)
        {
            if (string.IsNullOrEmpty(template)) return GenericErrorMessage;
            return Placeholder.Replace(template, m => FormatValue(GetPath(context, m.Groups[1].Value)));
        }

        internal static object? GetPath(IDictionary<string, object?> context, string path)
        {
            var segments = path.Split('.');
            context.TryGetValue(segments[0], out var current);
            foreach (var segment in segments.Skip(1))
            {
                if (JsRuntime.IsNullish(current)) return null;
                current = JsRuntime.GetProperty(current, segment);
            }
            return current is Undefined ? null : current;
        }

        private static string FormatValue(object? value)
        {
            switch (value)
            {
                case null: return "";
                case Undefined _: return "";
                case string s: return s;
                case DateTime dt: return dt.ToString(CultureInfo.CurrentCulture);
                case DateTimeOffset dto: return dto.ToString(CultureInfo.CurrentCulture);
                case IFormattable f when !(value is Enum): return JsRuntime.ToJsString(JsRuntime.Normalize(f));
                default: return value.ToString() ?? "";
            }
        }
    }

    /// <summary>Checks on a list of errors.</summary>
    public static class ValidationErrorExtensions
    {
        /// <summary>True when there is at least one error.</summary>
        public static bool HasErrors(this IEnumerable<ValidationError>? errors) => errors != null && errors.Any();
        /// <summary>True when there are no errors.</summary>
        public static bool Success(this IEnumerable<ValidationError>? errors) => !errors.HasErrors();
    }
}
