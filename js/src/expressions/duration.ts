/**
 * Durations: the `18y`, `30d`, `2h` literals of the expression language, which can be added to or subtracted from a
 * date (`model.dateOfBirth + 18y`). Also used by the range validators' relative bounds (`today-18y`).
 */

/** y years, M months, w weeks, d days, h hours, m minutes, s seconds. */
export type DurationUnit = 'y' | 'M' | 'w' | 'd' | 'h' | 'm' | 's';

/** All duration units, from years to seconds. */
export const DURATION_UNITS: readonly DurationUnit[] = ['y', 'M', 'w', 'd', 'h', 'm', 's'];

/** The value of a duration literal such as `18y`. Only a date can be added to or subtracted from it. */
export class Duration {
  /** Creates a duration of `amount` units. It can't be changed afterwards. */
  constructor(
    /** How many units. */
    readonly amount: number,
    /** The unit. */
    readonly unit: DurationUnit,
  ) {
    Object.freeze(this);
  }

  /** The duration as a literal of the expression language, such as `18y`. */
  toString(): string {
    return `${this.amount}${this.unit}`;
  }
}

/**
 * Returns a new date `amount` units after `date` (before it when negative). Years, months, weeks and days move the
 * calendar date in local time and keep the time of day; a day that doesn't exist in the target month becomes the
 * month's last day (Jan 31 + 1M is Feb 28 or 29, Feb 29 + 1y is Feb 28), as in .NET's `AddMonths`/`AddYears`.
 * Hours, minutes and seconds add elapsed time. The result is an invalid date when it is out of range.
 */
export function addDuration(date: Date, amount: number, unit: DurationUnit): Date {
  const result = new Date(date.getTime());
  switch (unit) {
    case 'y':
    case 'M': {
      const day = result.getDate();
      result.setDate(1);
      result.setMonth(result.getMonth() + (unit === 'y' ? amount * 12 : amount));
      const lastDay = new Date(result.getTime());
      lastDay.setMonth(lastDay.getMonth() + 1, 0); // day 0 of the next month is this month's last day
      result.setDate(Math.min(day, lastDay.getDate()));
      return result;
    }
    case 'w':
      result.setDate(result.getDate() + amount * 7);
      return result;
    case 'd':
      result.setDate(result.getDate() + amount);
      return result;
    case 'h':
      return new Date(date.getTime() + amount * 3_600_000);
    case 'm':
      return new Date(date.getTime() + amount * 60_000);
    case 's':
      return new Date(date.getTime() + amount * 1_000);
  }
}
