using System;
using System.Globalization;

namespace IdeaBlade.Validation.Expressions
{
    /// <summary>
    /// The value of a duration literal such as <c>18y</c> or <c>30d</c>, which can be added to or subtracted from a date
    /// (<c>model.dateOfBirth + 18y</c>). Port of js/src/expressions/duration.ts.
    /// </summary>
    public sealed class Duration
    {
        /// <summary>The units: y years, M months, w weeks, d days, h hours, m minutes, s seconds.</summary>
        public const string Units = "yMwdhms";

        /// <summary>
        /// Creates a duration. Throws an <see cref="ArgumentException"/> when <paramref name="unit"/> isn't one of the
        /// <see cref="Units"/>.
        /// </summary>
        public Duration(double amount, string unit)
        {
            if (unit.Length != 1 || Units.IndexOf(unit[0]) < 0) throw new ArgumentException($"Unknown duration unit '{unit}'", nameof(unit));
            Amount = amount;
            Unit = unit;
        }

        /// <summary>How many units.</summary>
        public double Amount { get; }
        /// <summary>The unit, one of the <see cref="Units"/>.</summary>
        public string Unit { get; }

        /// <summary>The duration as a literal of the expression language, such as <c>18y</c>.</summary>
        public override string ToString() => Amount.ToString("R", CultureInfo.InvariantCulture) + Unit;

        /// <summary>
        /// Returns the date <paramref name="amount"/> units after <paramref name="date"/> (before it when negative).
        /// Years, months, weeks and days move the calendar date in local time and keep the time of day; a day the target
        /// month doesn't have becomes its last day (Jan 31 + 1M is Feb 28 or 29). Hours, minutes and seconds add elapsed
        /// time. Throws <see cref="ArgumentOutOfRangeException"/> when the result is out of range.
        /// </summary>
        public static DateTime Add(DateTime date, double amount, string unit)
        {
            var local = date.Kind == DateTimeKind.Utc ? date.ToLocalTime() : date;
            try
            {
                switch (unit)
                {
                    case "y": return local.AddMonths(checked((int)amount * 12));
                    case "M": return local.AddMonths(checked((int)amount));
                    case "w": return local.AddDays(amount * 7);
                    case "d": return local.AddDays(amount);
                    case "h": return JsRuntime.FromEpochMilliseconds(JsRuntime.ToEpochMilliseconds(date) + amount * 3_600_000);
                    case "m": return JsRuntime.FromEpochMilliseconds(JsRuntime.ToEpochMilliseconds(date) + amount * 60_000);
                    case "s": return JsRuntime.FromEpochMilliseconds(JsRuntime.ToEpochMilliseconds(date) + amount * 1_000);
                    default: throw new ArgumentException($"Unknown duration unit '{unit}'", nameof(unit));
                }
            }
            catch (OverflowException e)
            {
                throw new ArgumentOutOfRangeException("The date is out of range", e);
            }
        }
    }
}
