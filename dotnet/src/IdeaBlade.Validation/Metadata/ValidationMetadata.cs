using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;
using IdeaBlade.Validation.Expressions;

namespace IdeaBlade.Validation.Metadata
{
    /// <summary>
    /// One rule of a model type, as it runs for that model type: the validator that enforces it (by name), its settings
    /// and message (<see cref="Context"/>), group and condition, and the property and model it belongs to.
    /// </summary>
    /// <remarks>
    /// Global rules and rules inherited through <c>extends</c> or a property's <c>from</c> are shared between model types in
    /// the configs, but each model type gets its own <see cref="RuleInfo"/> objects for them: <see cref="Model"/> is always
    /// the model type the rule runs for.
    /// </remarks>
    public sealed class RuleInfo : IReadOnlyRuleInfo
    {
        private readonly ConcurrentDictionary<bool, ValidatorBase> _validators = new ConcurrentDictionary<bool, ValidatorBase>();
        private ValidationContextBase? _context;

        internal RuleInfo(RuleConfig config, string? group, ModelMetadata model, PropertyMetadata? property, bool isGlobal = false)
        {
            IsGlobal = isGlobal;
            Config = config ?? throw new ArgumentNullException(nameof(config));
            if (string.IsNullOrEmpty(config.Validator)) throw new ValidationConfigurationException("Rule config lacks a validator");
            Group = group;
            Model = model ?? throw new ArgumentNullException(nameof(model));
            Property = property;
        }

        /// <summary>The rule as the metadata has it.</summary>
        public RuleConfig Config { get; }
        /// <summary>Optional stable identifier of the rule, reported as <see cref="ValidationError.Id"/>.</summary>
        public string? Id => Config.Id;
        /// <summary>Name of the registered validator that enforces the rule.</summary>
        public string Validator => Config.Validator;
        /// <summary>The group the rule is in, if any.</summary>
        public string? Group { get; }
        /// <summary>
        /// True for a rule from <c>global</c> in the metadata, which every model type runs. False for a model type's or
        /// property's own rules, and for those it inherits through <c>extends</c> or <c>from</c>.
        /// </summary>
        public bool IsGlobal { get; }
        /// <summary>True when the rule uses an asynchronous validator.</summary>
        public bool IsAsync => Config.Async;
        /// <summary>The rule's condition expression, if any.</summary>
        public string? Condition => Config.Condition;
        /// <summary>For a model-level rule: the properties its errors are about (<c>propertyNames</c> in the metadata).</summary>
        public IList<string>? PropertyNames => Config.PropertyNames;
        /// <summary>The property, for a property rule; null for a model-level rule.</summary>
        public PropertyMetadata? Property { get; }
        /// <summary>The model type the rule runs for, also for global and inherited rules.</summary>
        public ModelMetadata Model { get; }

        /// <summary>The validator's settings for this rule, and the message template (<c>context</c> in the metadata).</summary>
        public ValidationContextBase Context => _context ?? (_context = new ValidationContextBase(Config.Context));

        private IList<string>? _wrappedPropertyNames;
        private IReadOnlyList<string>? _readOnlyPropertyNames;

        IReadOnlyList<string>? IReadOnlyRuleInfo.PropertyNames
        {
            get
            {
                var names = Config.PropertyNames;
                if (names == null) return null;
                if (!ReferenceEquals(names, _wrappedPropertyNames))
                {
                    _readOnlyPropertyNames = new ReadOnlyCollection<string>(names);
                    _wrappedPropertyNames = names;
                }
                return _readOnlyPropertyNames;
            }
        }

        IReadOnlyDictionary<string, object?> IReadOnlyRuleInfo.Context => Context;
        IReadOnlyPropertyMetadata? IReadOnlyRuleInfo.Property => Property;
        IReadOnlyModelMetadata IReadOnlyRuleInfo.Model => Model;

        /// <summary>Evaluates the condition (if any). Variables: context, model, value, isClient, isServer and the expression scope.</summary>
        public bool EvalCondition(ValidationContext context, Func<ValidationContext, ValidationContext>? contextResolver = null)
        {
            var condition = Config.Condition;
            if (string.IsNullOrWhiteSpace(condition)) return true;
            var resolved = contextResolver != null ? contextResolver(context) : context;
            var model = resolved.Model;
            var value = resolved.PropertyName != null && model != null ? JsRuntime.GetProperty(model, resolved.PropertyName) : model;
            var scope = new Dictionary<string, object?>(StringComparer.Ordinal);
            if (resolved.ExpressionScope != null) foreach (var kvp in resolved.ExpressionScope) scope[kvp.Key] = kvp.Value;
            scope["context"] = resolved;
            scope["model"] = model;
            scope["value"] = value;
            scope["isClient"] = resolved.IsClient;
            scope["isServer"] = resolved.IsServer;
            try
            {
                return JsRuntime.Truthy(Model.Owner.ExpressionEvaluator.Evaluate(condition!, scope));
            }
            catch (Exception e)
            {
                throw new ValidationConfigurationException(
                    $"Condition '{condition}' failed for validator '{Validator}' and model type '{resolved.ModelType}': {e.Message}", e);
            }
        }

        /// <summary>Returns the validator that enforces the rule (created once per rule), by its name and <see cref="IsAsync"/>.</summary>
        public ValidatorBase GetValidator() => _validators.GetOrAdd(IsAsync, async =>
        {
            var factories = Model.Owner.ValidatorFactories.Where(f => f.Name == Validator).ToList();
            if (factories.Count == 0) throw new ValidationConfigurationException($"No validator factory registered with name '{Validator}'.");
            // Several factories may share a name (e.g. a sync and an async 'unique' validator); pick by async-ness.
            var validator = factories.Select(f => f.Fn(Group, Context)).FirstOrDefault(v => v.IsAsync == async);
            if (validator == null)
                throw new ValidationConfigurationException($"No {(async ? "asynchronous" : "synchronous")} validator registered with name '{Validator}'.");
            validator.Rule = this;
            return validator;
        });

        /// <summary>The rules of a <c>rules</c> list, with their groups.</summary>
        internal static IEnumerable<(RuleConfig Config, string? Group)> Flatten(IEnumerable<RuleOrGroupConfig>? configs)
        {
            foreach (var config in configs ?? Enumerable.Empty<RuleOrGroupConfig>())
            {
                if (config is RuleGroupConfig group) foreach (var rule in group.Rules) yield return (rule, group.Group);
                else if (config is RuleConfig rule) yield return (rule, null);
            }
        }
    }

    /// <summary>The rules that apply to every model type. Each model type gets its own <see cref="RuleInfo"/>s for them.</summary>
    public sealed class GlobalMetadata
    {
        internal GlobalMetadata(IEnumerable<GlobalMetadataConfig> configs)
        {
            RuleConfigs = configs.SelectMany(c => c.Rules ?? Enumerable.Empty<RuleOrGroupConfig>()).ToList();
        }

        /// <summary>The global rules as configured, from every metadata map.</summary>
        public IReadOnlyList<RuleOrGroupConfig> RuleConfigs { get; }
    }

    /// <summary>
    /// Supplies the rules of model type properties that live outside the validation metadata. A property's
    /// <c>from</c> reference inherits them.
    /// </summary>
    public interface IValidationRuleSource
    {
        /// <summary>Validator factories the returned rules refer to. They are registered along with the metadata.</summary>
        IEnumerable<ValidatorFactory> Validators { get; }

        /// <summary>
        /// The rules of a property, or null when this source doesn't know the property. Return a config, possibly without
        /// rules, for every property the source knows: <c>from</c> reports a reference nobody knows as an error.
        /// </summary>
        PropertyValidationConfig? GetPropertyRules(string modelType, string propertyName);
    }

    /// <summary>A property another property inherits its rules from (<c>"from": "Customer.email"</c>).</summary>
    public sealed class PropertyReference
    {
        /// <summary>Creates a reference to a model type's property.</summary>
        public PropertyReference(string modelType, string propertyName) { ModelType = modelType; PropertyName = propertyName; }
        /// <summary>The model type that has the property.</summary>
        public string ModelType { get; }
        /// <summary>The property's name in the metadata.</summary>
        public string PropertyName { get; }
    }

    /// <summary>Validation metadata for one property of a model.</summary>
    public sealed class PropertyMetadata : IReadOnlyPropertyMetadata
    {
        private readonly ValidationMetadata _owner;
        private readonly ModelMetadata _model;
        private IReadOnlyList<RuleInfo>? _rules;
        private IReadOnlyList<PropertyValidationConfig>? _resolvedConfigs;
        private readonly object _lock = new object();
        private bool _resolving;

        internal PropertyMetadata(string propertyName, IReadOnlyList<PropertyValidationConfig> configs, ModelMetadata model)
        {
            PropertyName = propertyName;
            Configs = configs;
            _model = model;
            _owner = model.Owner;
        }

        /// <summary>The property's name in the metadata.</summary>
        public string PropertyName { get; }
        /// <summary>This property's own configs, without the rules inherited through <c>from</c>.</summary>
        public IReadOnlyList<PropertyValidationConfig> Configs { get; }
        /// <summary>
        /// The name messages use for the property; null when neither the metadata nor a rule source sets one.
        /// </summary>
        public string? DisplayName => ResolvedConfigs.Select(c => c.DisplayName).LastOrDefault(v => v != null);

        /// <summary>The property whose rules this one inherits (<c>from</c>), if any.</summary>
        public PropertyReference? From
        {
            get
            {
                var from = Configs.Select(c => c.From).LastOrDefault(v => v != null);
                if (string.IsNullOrEmpty(from)) return null;
                var dot = from!.IndexOf('.');
                return dot < 0 ? new PropertyReference(from, PropertyName) : new PropertyReference(from.Substring(0, dot), from.Substring(dot + 1));
            }
        }

        /// <summary>
        /// The configs that make up this property: the inherited ones (<c>from</c>: first the rule sources, then the
        /// referenced property's metadata, recursively), followed by this property's own. Later configs win for scalar settings.
        /// </summary>
        public IReadOnlyList<PropertyValidationConfig> ResolvedConfigs
        {
            get
            {
                if (_resolvedConfigs != null) return _resolvedConfigs;
                var from = From;
                if (from == null) return _resolvedConfigs = Configs;
                lock (_lock)
                {
                    if (_resolving) throw new ValidationConfigurationException($"Property '{PropertyName}' has a circular 'from' chain through '{from.ModelType}.{from.PropertyName}'.");
                    _resolving = true;
                    try
                    {
                        var fromSources = _owner.RuleSources.Select(s => s.GetPropertyRules(from.ModelType, from.PropertyName)).Where(c => c != null).Select(c => c!).ToList();
                        var fromMetadata = _owner.GetModelMetadata(from.ModelType).GetProperty(from.PropertyName)?.ResolvedConfigs;
                        if (fromSources.Count == 0 && fromMetadata == null)
                            throw new ValidationConfigurationException($"Property '{PropertyName}' inherits from '{from.ModelType}.{from.PropertyName}', which has no metadata and no rule source knows.");
                        return _resolvedConfigs = fromSources.Concat(fromMetadata ?? Array.Empty<PropertyValidationConfig>()).Concat(Configs).ToList();
                    }
                    finally
                    {
                        _resolving = false;
                    }
                }
            }
        }

        /// <summary>The property's rules, inherited ones (<c>from</c>) and the shorthands included.</summary>
        public IReadOnlyList<RuleInfo> Rules
        {
            get
            {
                if (_rules != null) return _rules;
                var configs = ResolvedConfigs;
                var rules = configs.SelectMany(c => RuleInfo.Flatten(c.Rules)).Select(r => new RuleInfo(r.Config, r.Group, _model, this)).ToList();
                bool HasUngrouped(string validator) => rules.Any(r => r.Validator == validator && r.Group == null);

                var required = configs.Select(c => c.Required).LastOrDefault(v => v != null);
                if (required == true && !HasUngrouped("required"))
                    rules.Add(new RuleInfo(new RuleConfig("required") { Id = "REQUIRED" }, null, _model, this));
                var minLength = configs.Select(c => c.MinLength).LastOrDefault(v => v != null);
                if (minLength != null && !HasUngrouped("minLength"))
                    rules.Add(new RuleInfo(new RuleConfig("minLength") { Id = "MIN_LENGTH", Context = new Dictionary<string, object?> { ["minLength"] = minLength } }, null, _model, this));
                var maxLength = configs.Select(c => c.MaxLength).LastOrDefault(v => v != null);
                if (maxLength != null && !HasUngrouped("maxLength"))
                    rules.Add(new RuleInfo(new RuleConfig("maxLength") { Id = "MAX_LENGTH", Context = new Dictionary<string, object?> { ["maxLength"] = maxLength } }, null, _model, this));
                return _rules = rules;
            }
        }

        IReadOnlyList<IReadOnlyRuleInfo> IReadOnlyPropertyMetadata.Rules => Rules;

        /// <summary>
        /// Reads this property's value from a model. On a CLR object, the property is the one <paramref name="namingConvention"/>
        /// names (<c>stateId</c> → <c>StateId</c> by default), else the one of the metadata's name, else one that
        /// matches it case-insensitively.
        /// </summary>
        public object? GetValue(object? model, NamingConvention? namingConvention = null)
        {
            if (model == null) return null;
            if (model is IDictionary<string, object?> dict && dict.TryGetValue(PropertyName, out var direct)) return direct;
            var pi = NamingConvention.FindProperty(model.GetType(), PropertyName, namingConvention);
            if (pi != null) return pi.GetValue(model);
            return JsRuntime.Export(JsRuntime.GetProperty(model, PropertyName));
        }
    }

    /// <summary>Validation metadata for a model type.</summary>
    public sealed class ModelMetadata : IReadOnlyModelMetadata
    {
        private IReadOnlyList<RuleInfo>? _rules;
        private IReadOnlyList<(RuleConfig Config, string? Group, bool IsGlobal)>? _ruleConfigs;
        private IReadOnlyList<PropertyMetadata>? _properties;
        private readonly object _lock = new object();
        private bool _resolving;

        internal ModelMetadata(ValidationMetadata owner, string modelType, IReadOnlyList<ModelValidationConfig> configs)
        {
            Owner = owner;
            ModelType = modelType;
            Configs = configs;
        }

        /// <summary>The metadata this model type is part of.</summary>
        public ValidationMetadata Owner { get; }
        /// <summary>The name of the model type.</summary>
        public string ModelType { get; }
        /// <summary>The model type's own configs, one from each metadata map that defines it.</summary>
        public IReadOnlyList<ModelValidationConfig> Configs { get; }
        /// <summary>The model type this one inherits from (<c>extends</c>), if any.</summary>
        public string? Extends => Configs.Select(c => c.Extends).LastOrDefault(v => v != null);
        /// <summary>The model's condition: its own, or else the parent's.</summary>
        public string? Condition => Configs.Select(c => c.Condition).LastOrDefault(v => v != null) ?? Parent?.Condition;

        /// <summary>The metadata of the model type this one inherits from, if any.</summary>
        public ModelMetadata? Parent
        {
            get
            {
                var parentType = Extends;
                if (parentType == null) return null;
                if (parentType == ModelType) throw new ValidationConfigurationException($"Model type '{ModelType}' cannot extend itself.");
                return Owner.GetModelMetadata(parentType);
            }
        }

        /// <summary>
        /// Model-level rules: the global rules (or the parent's), followed by this model's own. All of them are this model
        /// type's own <see cref="RuleInfo"/>s, with <see cref="RuleInfo.Model"/> this model type.
        /// </summary>
        public IReadOnlyList<RuleInfo> Rules
        {
            get
            {
                if (_rules != null) return _rules;
                var configs = RuleConfigs;
                lock (_lock)
                {
                    // One list per model type: a validator is created and cached per RuleInfo.
                    return _rules ?? (_rules = configs.Select(r => new RuleInfo(r.Config, r.Group, this, null, r.IsGlobal)).ToList());
                }
            }
        }

        /// <summary>The configs of <see cref="Rules"/>: the global ones (or the parent's), then this model's own.</summary>
        private IReadOnlyList<(RuleConfig Config, string? Group, bool IsGlobal)> RuleConfigs
        {
            get
            {
                if (_ruleConfigs != null) return _ruleConfigs;
                lock (_lock)
                using (Guard())
                {
                    var inherited = Parent?.RuleConfigs ?? RuleInfo.Flatten(Owner.GlobalMetadata.RuleConfigs).Select(r => (r.Config, r.Group, IsGlobal: true));
                    var own = Configs.SelectMany(c => RuleInfo.Flatten(c.Rules)).Select(r => (r.Config, r.Group, IsGlobal: false));
                    return _ruleConfigs = inherited.Concat(own).ToList();
                }
            }
        }

        /// <summary>Property metadata, including inherited properties. Same-named properties are merged.</summary>
        public IReadOnlyList<PropertyMetadata> Properties
        {
            get
            {
                if (_properties != null) return _properties;
                lock (_lock)
                using (Guard())
                {
                    var byName = new List<KeyValuePair<string, List<PropertyValidationConfig>>>();
                    void Add(string name, IEnumerable<PropertyValidationConfig> configs)
                    {
                        var index = byName.FindIndex(p => p.Key == name);
                        if (index < 0) byName.Add(new KeyValuePair<string, List<PropertyValidationConfig>>(name, configs.ToList()));
                        else byName[index].Value.AddRange(configs);
                    }
                    foreach (var p in Parent?.Properties ?? Array.Empty<PropertyMetadata>()) Add(p.PropertyName, p.Configs);
                    foreach (var config in Configs)
                        foreach (var kvp in config.Properties) Add(kvp.Key, new[] { kvp.Value });
                    return _properties = byName.Select(p => new PropertyMetadata(p.Key, p.Value, this)).ToList();
                }
            }
        }

        private IDisposable Guard()
        {
            if (_resolving) throw new ValidationConfigurationException($"Model type '{ModelType}' has a circular 'extends' chain.");
            _resolving = true;
            return new Releaser(() => _resolving = false);
        }

        private sealed class Releaser : IDisposable
        {
            private readonly Action _release;
            public Releaser(Action release) { _release = release; }
            public void Dispose() => _release();
        }

        /// <summary>
        /// The metadata of one property by its metadata name, inherited ones included; null when it has none.
        /// </summary>
        public PropertyMetadata? GetProperty(string propertyName) => Properties.FirstOrDefault(p => p.PropertyName == propertyName);

        IReadOnlyModelMetadata? IReadOnlyModelMetadata.Parent => Parent;
        IReadOnlyList<IReadOnlyRuleInfo> IReadOnlyModelMetadata.Rules => Rules;
        IReadOnlyList<IReadOnlyPropertyMetadata> IReadOnlyModelMetadata.Properties => Properties;
        IReadOnlyPropertyMetadata? IReadOnlyModelMetadata.GetProperty(string propertyName) => GetProperty(propertyName);

        private volatile bool _keysChecked;

        /// <summary>
        /// Throws a <see cref="ValidationConfigurationException"/> if two of the model's rules would report errors with the
        /// same key. Errors are told apart by their key: the client's error visibility and form integrations rely on it, and
        /// the server's errors reach the client by key. The rules compared are the model's as they run: from every metadata
        /// map, the global rules, <c>extends</c> and <c>from</c>.
        /// </summary>
        /// <remarks>
        /// Two rules that both have a <c>condition</c> are not compared: they may never apply together, such as
        /// <c>required</c> when one setting is on and <c>required</c> when it is off. The service reports the errors it
        /// actually gets with the same key (<see cref="ValidationServiceOptions.OnDuplicateErrorKey"/>). The service runs
        /// this check before it first validates a model of the type; the result is kept until the metadata changes.
        /// </remarks>
        public void CheckErrorKeys()
        {
            if (_keysChecked) return;
            var rules = new List<(string Key, RuleInfo Rule, string? PropertyName)>();
            foreach (var rule in Rules) rules.Add((ValidatorBase.ErrorKey(rule.Validator, rule.Group, null, rule.Id), rule, null));
            foreach (var property in Properties)
                foreach (var rule in property.Rules)
                    rules.Add((ValidatorBase.ErrorKey(rule.Validator, rule.Group, property.PropertyName, rule.Id), rule, property.PropertyName));

            var clashes = rules
                .GroupBy(r => r.Key, StringComparer.Ordinal)
                .Where(g => g.Count() > 1 && g.Any(r => string.IsNullOrWhiteSpace(r.Rule.Condition)))
                .Select(g => $"'{g.Key}' ({string.Join(", ", g.Select(r => DescribeRule(r.Rule, r.PropertyName)))})")
                .ToList();
            if (clashes.Count > 0)
                throw new ValidationConfigurationException(
                    $"Model type '{ModelType}' has rules whose errors would share a key, which is how errors are told apart: " +
                    $"{string.Join("; ", clashes)}. A model-level rule's 'id' is part of its key; a property rule's key is its validator " +
                    "name, group and property. Give the rules different ids or groups, or combine them into one rule. The rules " +
                    "may come from several metadata maps, the global rules, 'extends' or 'from'.");
            _keysChecked = true;
        }

        /// <summary>A rule as an error message names it: <c>property 'city': 'expression' (id 'CITY_FORMAT', group 'submit')</c>.</summary>
        private static string DescribeRule(RuleInfo rule, string? propertyName)
        {
            var details = new[]
            {
                rule.Id != null ? $"id '{rule.Id}'" : null,
                rule.Group != null ? $"group '{rule.Group}'" : null,
                !string.IsNullOrWhiteSpace(rule.Condition) ? "with a condition" : null,
            }.Where(d => d != null);
            var detail = string.Join(", ", details);
            var where = propertyName != null ? $"property '{propertyName}'" : "model-level";
            return detail.Length > 0 ? $"{where}: '{rule.Validator}' ({detail})" : $"{where}: '{rule.Validator}'";
        }

        /// <summary>The properties that have at least one asynchronous rule.</summary>
        public IReadOnlyList<PropertyMetadata> GetAsyncProperties() => Properties.Where(p => p.Rules.Any(r => r.IsAsync)).ToList();

        /// <summary>
        /// Evaluates the model condition used when validating an entity store.
        /// Variables: model, entities, findEntity(id, type), store(type), isClient, isServer and the expression scope.
        /// </summary>
        public bool EvalCondition(IReadOnlyList<object> entities, object model, Func<object, string> modelTypeResolver, IDictionary<string, object?>? expressionScope = null)
        {
            var condition = Condition;
            if (string.IsNullOrWhiteSpace(condition)) return true;
            ExpressionFunction findEntity = args =>
            {
                var id = args.Length > 0 ? args[0] : null;
                var type = args.Length > 1 ? JsRuntime.ToJsString(args[1]) : null;
                return entities.FirstOrDefault(e => modelTypeResolver(e) == type && JsRuntime.StrictEquals(JsRuntime.GetProperty(e, "id"), id));
            };
            var scope = new Dictionary<string, object?>(StringComparer.Ordinal) { ["findEntity"] = findEntity };
            if (expressionScope != null) foreach (var kvp in expressionScope) scope[kvp.Key] = kvp.Value;
            scope["entities"] = entities;
            scope["model"] = model;
            scope["isClient"] = false;
            scope["isServer"] = true;
            try
            {
                return JsRuntime.Truthy(Owner.ExpressionEvaluator.Evaluate(condition!, scope));
            }
            catch (Exception e)
            {
                throw new ValidationConfigurationException($"Condition '{condition}' failed for model type '{ModelType}': {e.Message}", e);
            }
        }
    }

    /// <summary>
    /// The parsed validation metadata for all model types. Several metadata maps can be supplied; definitions of the
    /// same model type are merged (rules and properties concatenated, scalar settings use the last value).
    /// </summary>
    public sealed class ValidationMetadata
    {
        private readonly object _sync = new object();
        private IReadOnlyList<ModelValidationMetadataMap> _maps = Array.Empty<ModelValidationMetadataMap>();
        private ConcurrentDictionary<string, ModelMetadata> _models = new ConcurrentDictionary<string, ModelMetadata>(StringComparer.Ordinal);
        private GlobalMetadata? _global;

        /// <summary>
        /// Creates the metadata from its maps, the validators its rules name, and optionally an evaluator and rule
        /// sources.
        /// </summary>
        public ValidationMetadata(
            IEnumerable<ModelValidationMetadataMap>? metadata,
            IEnumerable<ValidatorFactory> validatorFactories,
            IExpressionEvaluator? expressionEvaluator = null,
            IEnumerable<IValidationRuleSource>? ruleSources = null)
        {
            RuleSources = (ruleSources ?? Enumerable.Empty<IValidationRuleSource>()).ToList();
            // The rule sources' factories; the same factory object registered twice counts once.
            ValidatorFactories = (validatorFactories ?? throw new ArgumentNullException(nameof(validatorFactories)))
                .Concat(RuleSources.SelectMany(s => s.Validators ?? Enumerable.Empty<ValidatorFactory>()))
                .Distinct()
                .ToList();
            ExpressionEvaluator = expressionEvaluator ?? new SafeExpressionEvaluator();
            SetMetadata(metadata ?? Enumerable.Empty<ModelValidationMetadataMap>(), suppressChangeEvent: true);
        }

        /// <summary>The registered validator factories, including those of the rule sources.</summary>
        public IReadOnlyList<ValidatorFactory> ValidatorFactories { get; }
        /// <summary>Evaluates the conditions and expressions.</summary>
        public IExpressionEvaluator ExpressionEvaluator { get; }
        /// <summary>Sources of property rules outside the metadata, consulted for <c>from</c> references.</summary>
        public IReadOnlyList<IValidationRuleSource> RuleSources { get; }

        /// <summary>Raised after <see cref="SetMetadata"/> replaces the metadata.</summary>
        public event EventHandler? MetadataChanged;

        /// <summary>The rules that apply to every model type.</summary>
        public GlobalMetadata GlobalMetadata
        {
            get
            {
                lock (_sync)
                {
                    return _global ?? (_global = new GlobalMetadata(_maps.Select(m => m.Global ?? new GlobalMetadataConfig())));
                }
            }
        }

        /// <summary>Model types with explicit metadata.</summary>
        public IReadOnlyList<string> ModelTypes => _maps.SelectMany(m => m.Models.Keys).Distinct().ToList();

        /// <summary>Returns metadata for a model type; types without explicit metadata get only the global rules.</summary>
        public ModelMetadata GetModelMetadata(string modelType) =>
            _models.GetOrAdd(modelType, type => new ModelMetadata(this, type, _maps.Select(m => m.Models.TryGetValue(type, out var c) ? c : null).Where(c => c != null).Select(c => c!).ToList()));

        /// <summary>Returns metadata for the model type named after a CLR type.</summary>
        public ModelMetadata GetModelMetadata(Type modelType) => GetModelMetadata(modelType.Name);
        /// <summary>Returns metadata for the model type named after a CLR type.</summary>
        public ModelMetadata GetModelMetadata<T>() => GetModelMetadata(typeof(T));

        /// <summary>Replaces the metadata.</summary>
        public void SetMetadata(IEnumerable<ModelValidationMetadataMap> metadata, bool suppressChangeEvent = false)
        {
            lock (_sync)
            {
                _maps = metadata.Where(m => m != null).ToList();
                _models = new ConcurrentDictionary<string, ModelMetadata>(StringComparer.Ordinal);
                _global = null;
            }
            if (!suppressChangeEvent) MetadataChanged?.Invoke(this, EventArgs.Empty);
        }

        /// <summary>Adds metadata maps to the existing metadata.</summary>
        public void AddMetadata(params ModelValidationMetadataMap[] metadata) => SetMetadata(_maps.Concat(metadata).ToList());
    }
}
