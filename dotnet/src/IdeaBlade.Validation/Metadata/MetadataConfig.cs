using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using IdeaBlade.Validation.Expressions;

namespace IdeaBlade.Validation.Metadata
{
    /// <summary>An entry in a <c>rules</c> list: a <see cref="RuleConfig"/> or a <see cref="RuleGroupConfig"/>.</summary>
    public abstract class RuleOrGroupConfig
    {
        internal RuleOrGroupConfig() { }
    }

    /// <summary>Configures one rule: the validator that enforces it, the validator's settings and message, and when it applies.</summary>
    public sealed class RuleConfig : RuleOrGroupConfig
    {
        /// <summary>Creates a rule for the named validator.</summary>
        public RuleConfig(string validator) { Validator = validator; }

        /// <summary>Name of the registered validator that enforces the rule.</summary>
        public string Validator { get; }
        /// <summary>Optional stable identifier of the rule, reported as <see cref="ValidationError.Id"/>.</summary>
        public string? Id { get; set; }
        /// <summary>The validator's settings for this rule, and the message template.</summary>
        public IDictionary<string, object?>? Context { get; set; }
        /// <summary>True to use the asynchronous validator registered under <see cref="Validator"/>.</summary>
        public bool Async { get; set; }
        /// <summary>Expression; the rule only applies when it evaluates truthy.</summary>
        public string? Condition { get; set; }
        /// <summary>
        /// For a model-level rule: the properties its errors are about, such as <c>["startDate", "endDate"]</c>
        /// for a rule that compares them (<see cref="ValidationError.PropertyNames"/>).
        /// </summary>
        public IList<string>? PropertyNames { get; set; }

        /// <summary>A rule with the named validator and its defaults.</summary>
        public static implicit operator RuleConfig(string validator) => new RuleConfig(validator);
    }

    /// <summary>A named group of rules.</summary>
    public sealed class RuleGroupConfig : RuleOrGroupConfig
    {
        /// <summary>Creates a group with the given rules.</summary>
        public RuleGroupConfig(string group, IEnumerable<RuleConfig> rules)
        {
            Group = group;
            Rules = rules.ToList();
        }

        /// <summary>The name of the group.</summary>
        public string Group { get; }
        /// <summary>The rules in the group.</summary>
        public IList<RuleConfig> Rules { get; }
    }

    /// <summary>The rules and settings of one property.</summary>
    public sealed class PropertyValidationConfig
    {
        /// <summary>
        /// Inherit the rules of another model type's property: <c>"Customer"</c> for the property of the same name, or
        /// <c>"Customer.email"</c>. The property gets that property's rules and display name, from the metadata and
        /// from the registered <see cref="IValidationRuleSource"/>s; its own settings are added on top.
        /// </summary>
        public string? From { get; set; }
        /// <summary>The name messages use for the property. Default: the property's name in the model.</summary>
        public string? DisplayName { get; set; }
        /// <summary>Shorthand for a rule with the <c>required</c> validator.</summary>
        public bool? Required { get; set; }
        /// <summary>Shorthand for a rule with the <c>minLength</c> validator.</summary>
        public int? MinLength { get; set; }
        /// <summary>Shorthand for a rule with the <c>maxLength</c> validator.</summary>
        public int? MaxLength { get; set; }
        /// <summary>The property's rules, in addition to the shorthands.</summary>
        public IList<RuleOrGroupConfig> Rules { get; set; } = new List<RuleOrGroupConfig>();
    }

    /// <summary>The rules of one model type: about the model as a whole, and per property.</summary>
    public sealed class ModelValidationConfig
    {
        /// <summary>Name of another model type whose rules and properties are inherited.</summary>
        public string? Extends { get; set; }
        /// <summary>Model-level rules; their validators receive the whole model as value.</summary>
        public IList<RuleOrGroupConfig> Rules { get; set; } = new List<RuleOrGroupConfig>();
        /// <summary>The rules and settings per property, by metadata name.</summary>
        public IDictionary<string, PropertyValidationConfig> Properties { get; set; } = new Dictionary<string, PropertyValidationConfig>(StringComparer.Ordinal);
        /// <summary>Expression; models for which it is falsy are skipped when validating an entity store.</summary>
        public string? Condition { get; set; }
    }

    /// <summary>The <c>global</c> section of the metadata.</summary>
    public sealed class GlobalMetadataConfig
    {
        /// <summary>Rules applied to every model type.</summary>
        public IList<RuleOrGroupConfig> Rules { get; set; } = new List<RuleOrGroupConfig>();
    }

    /// <summary>
    /// Validation metadata keyed by model type, plus an optional <c>global</c> section. Same JSON format as the
    /// TypeScript package (see spec/validation-metadata.schema.json).
    /// </summary>
    /// <remarks>
    /// Metadata in the format before IdeaBlade Validation 0.4.0 (<c>validators</c> lists, rules with a <c>name</c>) is not
    /// read: it throws a <see cref="ValidationConfigurationException"/> that says how to migrate it.
    /// </remarks>
    public sealed class ModelValidationMetadataMap
    {
        /// <summary>The message for metadata in the format before 0.4.0, after where it was found.</summary>
        internal const string OldFormatMessage =
            "'validators' is now 'rules' (IdeaBlade Validation 0.4.0); in a rule, 'name' is now 'validator'. " +
            "Open the metadata in IdeaBlade Validation Editor to migrate it.";

        /// <summary>Rules that apply to every model type.</summary>
        public GlobalMetadataConfig? Global { get; set; }
        /// <summary>The rules per model type.</summary>
        public IDictionary<string, ModelValidationConfig> Models { get; } = new Dictionary<string, ModelValidationConfig>(StringComparer.Ordinal);

        /// <summary>Parses metadata JSON.</summary>
        public static ModelValidationMetadataMap Parse(string json)
        {
            using (var doc = JsonDocument.Parse(json, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }))
            {
                return FromJson(doc.RootElement);
            }
        }

        /// <summary>Reads metadata JSON from a stream.</summary>
        public static ModelValidationMetadataMap Load(Stream stream)
        {
            using (var doc = JsonDocument.Parse(stream, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true }))
            {
                return FromJson(doc.RootElement);
            }
        }

        /// <summary>Reads a metadata JSON file.</summary>
        public static ModelValidationMetadataMap LoadFile(string path)
        {
            using (var stream = File.OpenRead(path))
            {
                return Load(stream);
            }
        }

        /// <summary>Reads metadata from a JSON node.</summary>
        public static ModelValidationMetadataMap FromJson(JsonNode node) => Parse(node.ToJsonString());

        /// <summary>Reads metadata from a JSON element.</summary>
        public static ModelValidationMetadataMap FromJson(JsonElement root)
        {
            if (root.ValueKind != JsonValueKind.Object) throw new ValidationConfigurationException("Validation metadata must be a JSON object");
            var map = new ModelValidationMetadataMap();
            foreach (var prop in root.EnumerateObject())
            {
                if (prop.Name == "$schema" || prop.Name == "$comment") continue;
                if (prop.Name == "global")
                {
                    map.Global = ReadGlobal(prop.Value);
                    continue;
                }
                map.Models[prop.Name] = ReadModel(prop.Value, prop.Name);
            }
            return map;
        }

        /// <summary>Throws the migration error when <paramref name="el"/> has a <c>validators</c> key (the format before 0.4.0).</summary>
        private static void RejectValidatorsKey(JsonElement el, string path)
        {
            if (el.ValueKind == JsonValueKind.Object && el.TryGetProperty("validators", out _))
                throw OldFormat(path + ".validators");
        }

        private static ValidationConfigurationException OldFormat(string path, string? rule = null) =>
            new ValidationConfigurationException($"Validation metadata in the old format at '{path}'{(rule != null ? " (" + rule + ")" : "")}: {OldFormatMessage}");

        private static GlobalMetadataConfig ReadGlobal(JsonElement el)
        {
            if (el.ValueKind != JsonValueKind.Object) throw new ValidationConfigurationException("'global' must be an object");
            RejectValidatorsKey(el, "global");
            var global = new GlobalMetadataConfig();
            if (el.TryGetProperty("rules", out var rules)) global.Rules = ReadRules(rules, "global.rules");
            return global;
        }

        private static ModelValidationConfig ReadModel(JsonElement el, string path)
        {
            if (el.ValueKind != JsonValueKind.Object) throw new ValidationConfigurationException($"'{path}' must be an object");
            RejectValidatorsKey(el, path);
            var model = new ModelValidationConfig();
            foreach (var prop in el.EnumerateObject())
            {
                switch (prop.Name)
                {
                    case "extends": model.Extends = prop.Value.GetString(); break;
                    case "condition": model.Condition = prop.Value.GetString(); break;
                    case "rules": model.Rules = ReadRules(prop.Value, path + ".rules"); break;
                    case "properties":
                        foreach (var p in prop.Value.EnumerateObject()) model.Properties[p.Name] = ReadProperty(p.Value, path + ".properties." + p.Name);
                        break;
                }
            }
            return model;
        }

        private static PropertyValidationConfig ReadProperty(JsonElement el, string path)
        {
            if (el.ValueKind != JsonValueKind.Object) throw new ValidationConfigurationException($"'{path}' must be an object");
            RejectValidatorsKey(el, path);
            var config = new PropertyValidationConfig();
            foreach (var prop in el.EnumerateObject())
            {
                switch (prop.Name)
                {
                    case "from": config.From = prop.Value.GetString(); break;
                    case "displayName": config.DisplayName = prop.Value.GetString(); break;
                    case "required": config.Required = prop.Value.ValueKind == JsonValueKind.True; break;
                    case "minLength": config.MinLength = prop.Value.ValueKind == JsonValueKind.Number ? prop.Value.GetInt32() : (int?)null; break;
                    case "maxLength": config.MaxLength = prop.Value.ValueKind == JsonValueKind.Number ? prop.Value.GetInt32() : (int?)null; break;
                    case "rules": config.Rules = ReadRules(prop.Value, path + ".rules"); break;
                }
            }
            return config;
        }

        private static IList<RuleOrGroupConfig> ReadRules(JsonElement el, string path)
        {
            if (el.ValueKind != JsonValueKind.Array) throw new ValidationConfigurationException($"'{path}' must be an array");
            var list = new List<RuleOrGroupConfig>();
            foreach (var item in el.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.Object && item.TryGetProperty("group", out var group) && group.ValueKind == JsonValueKind.String)
                {
                    var groupPath = path + "." + group.GetString();
                    RejectValidatorsKey(item, groupPath);
                    var rules = item.TryGetProperty("rules", out var r) ? ReadRules(r, groupPath).OfType<RuleConfig>() : Enumerable.Empty<RuleConfig>();
                    list.Add(new RuleGroupConfig(group.GetString()!, rules));
                }
                else list.Add(ReadRule(item, path));
            }
            return list;
        }

        private static RuleConfig ReadRule(JsonElement el, string path)
        {
            if (el.ValueKind == JsonValueKind.String) return new RuleConfig(el.GetString()!);
            if (el.ValueKind == JsonValueKind.Object && !el.TryGetProperty("validator", out _) && el.TryGetProperty("name", out _))
                throw OldFormat(path, el.GetRawText());
            if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty("validator", out var validator) || validator.ValueKind != JsonValueKind.String)
                throw new ValidationConfigurationException($"Rule in '{path}' lacks a validator: {el.GetRawText()}");
            var config = new RuleConfig(validator.GetString()!);
            if (el.TryGetProperty("id", out var id)) config.Id = id.GetString();
            if (el.TryGetProperty("async", out var async)) config.Async = async.ValueKind == JsonValueKind.True;
            if (el.TryGetProperty("condition", out var condition)) config.Condition = condition.GetString();
            if (el.TryGetProperty("propertyNames", out var propertyNames) && propertyNames.ValueKind == JsonValueKind.Array)
                config.PropertyNames = propertyNames.EnumerateArray().Select(n => n.GetString()!).ToList();
            if (el.TryGetProperty("context", out var context) && context.ValueKind == JsonValueKind.Object)
                config.Context = (Dictionary<string, object?>)JsRuntime.FromJson(context)!;
            return config;
        }
    }

    /// <summary>Thrown for metadata that cannot be honoured (unknown validator, failing condition, the format before 0.4.0, ...).</summary>
    public class ValidationConfigurationException : Exception
    {
        /// <summary>Creates the exception.</summary>
        public ValidationConfigurationException(string message, Exception? inner = null) : base(message, inner) { }
    }
}
