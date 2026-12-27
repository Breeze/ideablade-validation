/** Thrown when an expression cannot be parsed or uses unsupported syntax. */
export class ExpressionSyntaxError extends Error {
  /** The error's name, `ExpressionSyntaxError`. */
  override readonly name = 'ExpressionSyntaxError';

  /** The message combines the reason, the position and the expression. */
  constructor(
    /** What is wrong, without the position and the expression. */
    readonly reason: string,
    /** The expression that could not be parsed. */
    readonly expression: string,
    /** Where parsing failed: a zero-based index into the expression. */
    readonly position: number,
  ) {
    super(`${reason} (at position ${position} in expression: ${expression})`);
  }
}

/** Thrown when evaluating a syntactically valid expression fails (unknown identifier, disallowed call, step budget exceeded...). */
export class ExpressionEvaluationError extends Error {
  /** The error's name, `ExpressionEvaluationError`. */
  override readonly name = 'ExpressionEvaluationError';

  /** The message combines the reason and the expression. */
  constructor(
    /** What went wrong, without the expression. */
    readonly reason: string,
    /** The expression that failed. */
    readonly expression: string,
  ) {
    super(`${reason} (in expression: ${expression})`);
  }
}
