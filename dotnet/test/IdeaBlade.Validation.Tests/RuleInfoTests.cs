using System.Reflection;
using IdeaBlade.Validation.Metadata;
using IdeaBlade.Validation.Validators;
using Xunit;

namespace IdeaBlade.Validation.Tests;

/// <summary>The rules of a model type, and what a rule filter gets: read-only views of the live metadata.</summary>
public class RuleInfoTests
{
    private const string Metadata = """
        {
          "global": { "rules": [{ "validator": "expression", "id": "HAS_ID", "context": { "expression": "model.id != null", "messageTemplate": "Missing id" } }] },
          "Booking": {
            "rules": [
              { "validator": "expression", "id": "START_BEFORE_END", "propertyNames": ["startDate", "endDate"], "context": { "expression": "true" } }
            ],
            "properties": { "name": { "displayName": "Name", "required": true } }
          },
          "LongBooking": { "extends": "Booking" },
          "BookingCopy": { "properties": { "label": { "from": "Booking.name" } } }
        }
        """;

    private static ValidationService CreateService() =>
        new(new ValidationMetadata(new[] { ModelValidationMetadataMap.Parse(Metadata) }, DefaultValidators.All));

    private static List<IReadOnlyRuleInfo> RulesSeen(ValidationService service, string modelType)
    {
        var rules = new List<IReadOnlyRuleInfo>();
        service.ValidateModel(new Dictionary<string, object?> { ["id"] = 1, ["name"] = "x", ["label"] = "x" }, modelType, new ValidationOptions
        {
            RuleFilter = r =>
            {
                rules.Add(r);
                return true;
            },
        });
        return rules;
    }

    [Fact]
    public void ViewsReadTheLiveMetadata()
    {
        var service = CreateService();
        var rules = RulesSeen(service, "LongBooking");

        var startBeforeEnd = Assert.Single(rules, r => r.Id == "START_BEFORE_END");
        Assert.Equal("expression", startBeforeEnd.Validator);
        Assert.Equal(new[] { "startDate", "endDate" }, startBeforeEnd.PropertyNames);
        Assert.Equal("true", startBeforeEnd.Context["expression"]);
        Assert.Null(startBeforeEnd.Property);
        Assert.Equal("LongBooking", startBeforeEnd.Model.ModelType);
        Assert.Equal("Booking", startBeforeEnd.Model.Extends);
        Assert.Equal("Booking", startBeforeEnd.Model.Parent!.ModelType);
        Assert.Contains(startBeforeEnd.Model.Rules, r => r.Id == "HAS_ID");
        Assert.Equal("Name", startBeforeEnd.Model.GetProperty("name")!.DisplayName);

        var required = Assert.Single(rules, r => r.Validator == "required");
        Assert.Equal("name", required.Property!.PropertyName);
        Assert.Equal("x", required.Property.GetValue(new Dictionary<string, object?> { ["name"] = "x" }));

        // The views are the metadata objects themselves, not copies.
        var model = service.ValidationMetadata.GetModelMetadata("LongBooking");
        Assert.Same(model, startBeforeEnd.Model);
        Assert.Same(model.Rules.Single(r => r.Id == "START_BEFORE_END"), startBeforeEnd);
        Assert.Same(model.GetProperty("name")!.Rules.Single(), required);
    }

    [Fact]
    public void EachModelTypeHasItsOwnRuleInfosForGlobalAndInheritedRules()
    {
        var service = CreateService();
        var metadata = service.ValidationMetadata;
        var booking = metadata.GetModelMetadata("Booking");
        var longBooking = metadata.GetModelMetadata("LongBooking");
        var copy = metadata.GetModelMetadata("BookingCopy");

        // Global rule: one RuleInfo per model type, each with that model.
        var globalRules = new[] { booking, longBooking, copy, metadata.GetModelMetadata("Unknown") }
            .Select(m => (Model: m, Rule: m.Rules.Single(r => r.Id == "HAS_ID"))).ToList();
        Assert.All(globalRules, x => Assert.Same(x.Model, x.Rule.Model));
        Assert.Equal(4, globalRules.Select(x => x.Rule).Distinct().Count());

        // Inherited through extends: the model rule and the property rule.
        var inherited = longBooking.Rules.Single(r => r.Id == "START_BEFORE_END");
        Assert.Same(longBooking, inherited.Model);
        Assert.NotSame(booking.Rules.Single(r => r.Id == "START_BEFORE_END"), inherited);
        var inheritedRequired = longBooking.GetProperty("name")!.Rules.Single();
        Assert.Same(longBooking, inheritedRequired.Model);
        Assert.Same(longBooking.GetProperty("name"), inheritedRequired.Property);

        // Inherited through from.
        var fromRule = copy.GetProperty("label")!.Rules.Single();
        Assert.Equal("required", fromRule.Validator);
        Assert.Same(copy, fromRule.Model);
        Assert.Same(copy.GetProperty("label"), fromRule.Property);

        // And the filter sees the model being validated.
        Assert.All(RulesSeen(service, "LongBooking"), r => Assert.Equal("LongBooking", r.Model.ModelType));
        Assert.All(RulesSeen(service, "BookingCopy"), r => Assert.Equal("BookingCopy", r.Model.ModelType));
    }

    [Fact]
    public void GetValidatorCreatesTheRulesValidatorOnce()
    {
        var model = CreateService().ValidationMetadata.GetModelMetadata("Booking");
        var rule = model.Rules.Single(r => r.Id == "START_BEFORE_END");

        var validator = rule.GetValidator();
        Assert.Equal("expression", validator.Name);
        Assert.False(validator.IsAsync);
        Assert.Same(rule, validator.Rule);
        Assert.Same(validator, rule.GetValidator());

        var required = model.GetProperty("name")!.Rules.Single();
        Assert.Equal("required", required.GetValidator().Name);
        Assert.Same(required, required.GetValidator().Rule);
    }

    [Fact]
    public void FiltersByValidatorPropertyAndGroup()
    {
        var service = CreateService();
        var invalid = new Dictionary<string, object?> { ["name"] = "" };

        Assert.Equal(new[] { "HAS_ID", "REQUIRED" },
            service.ValidateModel(invalid, "Booking", new ValidationOptions { RuleFilter = r => r.Group == null }).Select(e => e.Id).OrderBy(i => i, StringComparer.Ordinal));
        Assert.Equal(new[] { "REQUIRED" },
            service.ValidateModel(invalid, "Booking", new ValidationOptions { RuleFilter = r => r.Validator != "expression" }).Select(e => e.Id));
        Assert.Equal(new[] { "REQUIRED" },
            service.ValidateModel(invalid, "Booking", new ValidationOptions { RuleFilter = r => r.Property?.PropertyName == "name" }).Select(e => e.Id));
        Assert.Empty(service.ValidateModel(invalid, "Booking", new ValidationOptions { RuleFilter = r => r.Model.ModelType != "Booking" }));
    }

    [Fact]
    public void PropertyNamesCannotBeChangedThroughTheView()
    {
        var model = CreateService().ValidationMetadata.GetModelMetadata("Booking");
        IReadOnlyRuleInfo view = model.Rules.Single(r => r.Id == "START_BEFORE_END");
        Assert.False(view.PropertyNames is IList<string> { IsReadOnly: false });
    }

    /// <summary>
    /// Walks everything reachable from <see cref="IReadOnlyRuleInfo"/>, what a rule filter gets: no setters, no mutable
    /// collections, and no metadata classes (which have settable configs and <c>Owner</c>). Fails when a member added to
    /// a view breaks that.
    /// </summary>
    [Fact]
    public void NothingReachableFromARuleFilterCanBeSet()
    {
        var problems = new List<string>();
        var seen = new HashSet<Type>();

        void Check(Type type, string path)
        {
            type = Nullable.GetUnderlyingType(type) ?? type;
            if (type.IsPrimitive || type.IsEnum || type == typeof(string) || type == typeof(object) || type == typeof(void)) return;
            if (type.IsGenericType && (type.GetGenericTypeDefinition() == typeof(IReadOnlyList<>) || type.GetGenericTypeDefinition() == typeof(IReadOnlyDictionary<,>)))
            {
                foreach (var argument in type.GetGenericArguments()) Check(argument, path + "[]");
                return;
            }
            var allowed = type == typeof(PropertyReference) ||
                (type.IsInterface && type.Namespace == typeof(IReadOnlyModelMetadata).Namespace && type.Name.StartsWith("IReadOnly", StringComparison.Ordinal));
            if (!allowed)
            {
                problems.Add($"{path}: {type.Name}");
                return;
            }
            if (!seen.Add(type)) return;
            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                if (property.SetMethod?.IsPublic == true) problems.Add($"{path}.{property.Name} has a setter");
                Check(property.PropertyType, $"{path}.{property.Name}");
            }
            foreach (var method in type.GetMethods(BindingFlags.Public | BindingFlags.Instance).Where(m => !m.IsSpecialName && m.DeclaringType != typeof(object) && m.DeclaringType != typeof(ValueType)))
            {
                Check(method.ReturnType, $"{path}.{method.Name}()");
            }
        }

        Check(typeof(RuleFilter).GetMethod("Invoke")!.GetParameters().Single().ParameterType, "rule");
        Assert.Contains(typeof(IReadOnlyRuleInfo), seen);
        Assert.Empty(problems);
    }
}
