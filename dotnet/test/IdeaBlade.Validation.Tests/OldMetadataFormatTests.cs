using IdeaBlade.Validation.Metadata;
using Xunit;

namespace IdeaBlade.Validation.Tests;

/// <summary>
/// Metadata in the format before 0.4.0 (<c>validators</c> lists, rules with a <c>name</c>) is not read. It must fail
/// loudly, saying where and how to migrate, not load as metadata without rules.
/// </summary>
public class OldMetadataFormatTests
{
    private const string Migration = "'validators' is now 'rules' (IdeaBlade Validation 0.4.0); in a rule, 'name' is now 'validator'. Open the metadata in IdeaBlade Validation Editor to migrate it.";

    [Theory]
    [InlineData("""{ "global": { "validators": ["required"] } }""", "'global.validators'")]
    [InlineData("""{ "Order": { "validators": ["required"] } }""", "'Order.validators'")]
    [InlineData("""{ "Order": { "properties": { "code": { "validators": ["required"] } } } }""", "'Order.properties.code.validators'")]
    [InlineData("""{ "Order": { "rules": [{ "group": "submit", "validators": ["required"] }] } }""", "'Order.rules.submit.validators'")]
    [InlineData("""{ "Order": { "properties": { "code": { "rules": [{ "name": "required", "id": "CODE" }] } } } }""", "'Order.properties.code.rules' ({ \"name\": \"required\", \"id\": \"CODE\" })")]
    [InlineData("""{ "Order": { "rules": [{ "group": "submit", "rules": [{ "name": "expression" }] }] } }""", "'Order.rules.submit' (")]
    public void ThrowsTheMigrationError(string json, string where)
    {
        var ex = Assert.Throws<ValidationConfigurationException>(() => ModelValidationMetadataMap.Parse(json));
        Assert.Contains(Migration, ex.Message);
        Assert.Contains(where, ex.Message);
    }

    [Fact]
    public void ARuleWithBothNameAndValidatorIsNotTheOldFormat()
    {
        // 'name' is no key of a rule; the schema reports it. Loading only rejects what the old format looked like.
        var map = ModelValidationMetadataMap.Parse("""{ "Order": { "rules": [{ "validator": "required", "name": "x" }] } }""");
        Assert.Equal("required", Assert.IsType<RuleConfig>(map.Models["Order"].Rules.Single()).Validator);
    }

    [Fact]
    public void ARuleWithoutAValidatorIsAConfigurationError()
    {
        var ex = Assert.Throws<ValidationConfigurationException>(() => ModelValidationMetadataMap.Parse("""{ "Order": { "rules": [{ "id": "X" }] } }"""));
        Assert.Contains("lacks a validator", ex.Message);
        Assert.DoesNotContain("0.4.0", ex.Message);
    }
}
