using IdeaBlade.Validation.Expressions;
using IdeaBlade.Validation.Validators;
using Xunit;

namespace IdeaBlade.Validation.Tests;

/// <summary>Durations (<c>model.dateOfBirth + 18y</c>) with CLR values. The shared cases are in spec/expression-conformance.json.</summary>
public class DurationTests
{
    private static readonly SafeExpressionEvaluator Evaluator = new();

    private static object? Eval(string expr, object model) =>
        Evaluator.Evaluate(expr, new Dictionary<string, object?> { ["model"] = model });

    private sealed class Resource
    {
        public DateTime? DateOfBirth { get; set; }
        public DateTime? HireDate { get; set; }
        public DateTimeOffset? Started { get; set; }
        public int Year { get; set; }
    }

    [Fact]
    public void AddsDurationsToClrDates()
    {
        var resource = new Resource { DateOfBirth = new DateTime(2000, 5, 15, 8, 30, 0), HireDate = new DateTime(2018, 5, 15, 9, 0, 0) };
        Assert.Equal(new DateTime(2018, 5, 15, 8, 30, 0), Eval("model.dateOfBirth + 18y", resource));
        Assert.Equal(true, Eval("model.dateOfBirth + 18y <= model.hireDate", resource));
        resource.HireDate = new DateTime(2018, 5, 14);
        Assert.Equal(false, Eval("model.dateOfBirth+18y <= model.hireDate", resource));
    }

    [Fact]
    public void MissingDatesGiveUndefined()
    {
        var resource = new Resource { HireDate = new DateTime(2018, 5, 15) };
        Assert.Null(Eval("model.dateOfBirth + 18y", resource)); // undefined, which Evaluate returns as null
        Assert.Equal(false, Eval("model.dateOfBirth + 18y <= model.hireDate", resource));
        Assert.Equal(false, Eval("model.dateOfBirth + 18y > model.hireDate", resource));
    }

    [Fact]
    public void UtcDatesMoveInLocalTime()
    {
        var local = new DateTime(2024, 1, 31, 9, 0, 0, DateTimeKind.Local);
        var resource = new Resource { Started = new DateTimeOffset(local) };
        var result = Assert.IsType<DateTime>(Eval("model.started + 1M", resource));
        Assert.Equal(new DateTime(2024, 2, 29, 9, 0, 0), result.Kind == DateTimeKind.Utc ? result.ToLocalTime() : result);
    }

    [Fact]
    public void SaysWhatWentWrong()
    {
        var e = Assert.Throws<ExpressionEvaluationException>(() => Eval("model.year + 1y", new Resource { Year = 2024 }));
        Assert.Contains("Cannot add a duration (1y) to a number; durations go with dates", e.Message);
        e = Assert.Throws<ExpressionEvaluationException>(() => Eval("1y + 1y", new Resource()));
        Assert.Contains("A duration (1y) can only be added to or subtracted from a date", e.Message);
        var s = Assert.Throws<ExpressionSyntaxException>(() => Eval("model.year + 1.5d", new Resource()));
        Assert.Contains("A duration needs a whole number, like 18y or 36h, not '1.5d'", s.Message);
    }

    [Fact]
    public void RangeBoundsUseTheSameArithmetic()
    {
        var jan31 = new DateTime(2024, 1, 31, 9, 0, 0);
        Assert.Equal(new DateTime(2024, 2, 29), RangeBounds.Resolve("today+1M", jan31));
        Assert.Equal(new DateTime(2025, 2, 28), RangeBounds.Resolve("now+1y", new DateTime(2024, 2, 29)));
        Assert.Equal(new DateTime(2024, 1, 31, 8, 30, 0), RangeBounds.Resolve("now-30m", jan31));
    }
}
