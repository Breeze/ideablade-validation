using System.Reflection;
using IdeaBlade.Validation.Metadata;
using IdeaBlade.Validation.Validators;
using Xunit;

namespace IdeaBlade.Validation.Tests;

/// <summary>What a rule filter gets: read-only views of the live metadata.</summary>
public class RuleInfoTests
{
    private const string Metadata = """
        {
          "global": { "validators": [{ "name": "expression", "id": "HAS_ID", "context": { "expression": "model.id != null", "messageTemplate": "Missing id" } }] },
          "Booking": {
            "validators": [
              { "name": "expression", "id": "START_BEFORE_END", "propertyNames": ["startDate", "endDate"], "context": { "expression": "true" } }
            ],
            "properties": { "name": { "displayName": "Name", "required": true } }
          },
          "LongBooking": { "extends": "Booking" }
        }
        """;

    private static ValidationService CreateService() =>
        new(new ValidationMetadata(new[] { ModelValidationMetadataMap.Parse(Metadata) }, DefaultValidators.All));

    [Fact]
    public void ViewsReadTheLiveMetadata()
    {
        var service = CreateService();
        var rules = new List<RuleInfo>();
        service.ValidateModel(new Dictionary<string, object?> { ["id"] = 1, ["name"] = "x" }, "LongBooking", new ValidationOptions
        {
            RuleFilter = r =>
            {
                rules.Add(r);
                return true;
            },
        });

        var startBeforeEnd = Assert.Single(rules, r => r.Validator.Id == "START_BEFORE_END");
        Assert.Equal(new[] { "startDate", "endDate" }, startBeforeEnd.Validator.PropertyNames);
        Assert.Equal("true", startBeforeEnd.Validator.Context["expression"]);
        Assert.Null(startBeforeEnd.Property);
        Assert.Equal("LongBooking", startBeforeEnd.Model.ModelType);
        Assert.Equal("Booking", startBeforeEnd.Model.Extends);
        Assert.Equal("Booking", startBeforeEnd.Model.Parent!.ModelType);
        Assert.Contains(startBeforeEnd.Model.Validators, v => v.Id == "HAS_ID");
        Assert.Equal("Name", startBeforeEnd.Model.GetProperty("name")!.DisplayName);

        var required = Assert.Single(rules, r => r.Validator.Name == "required");
        Assert.Equal("name", required.Property!.PropertyName);
        Assert.Equal("x", required.Property.GetValue(new Dictionary<string, object?> { ["name"] = "x" }));

        // The views are the metadata objects themselves, not copies.
        var model = service.ValidationMetadata.GetModelMetadata("LongBooking");
        Assert.Same(model, startBeforeEnd.Model);
        Assert.Same(model.Validators.Single(v => v.Id == "START_BEFORE_END"), startBeforeEnd.Validator);
    }

    [Fact]
    public void PropertyNamesCannotBeChangedThroughTheView()
    {
        var model = CreateService().ValidationMetadata.GetModelMetadata("Booking");
        IReadOnlyValidatorMetadata view = model.Validators.Single(v => v.Id == "START_BEFORE_END");
        Assert.False(view.PropertyNames is IList<string> { IsReadOnly: false });
    }

    /// <summary>
    /// Walks everything reachable from <see cref="RuleInfo"/>: no setters, no mutable collections, and no metadata
    /// classes (which have settable configs and <c>Owner</c>). Fails when a member added to a view breaks that.
    /// </summary>
    [Fact]
    public void NothingReachableFromRuleInfoCanBeSet()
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
            var allowed = type == typeof(RuleInfo) || type == typeof(PropertyReference) ||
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

        Check(typeof(RuleInfo), "RuleInfo");
        Assert.Empty(problems);
    }
}
