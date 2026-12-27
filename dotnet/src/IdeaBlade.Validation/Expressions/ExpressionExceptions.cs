using System;

namespace IdeaBlade.Validation.Expressions
{
    /// <summary>Thrown when an expression cannot be parsed or uses unsupported syntax.</summary>
    public class ExpressionSyntaxException : Exception
    {
        /// <summary>The message combines the reason, the position and the expression.</summary>
        public ExpressionSyntaxException(string reason, string expression, int position)
            : base($"{reason} (at position {position} in expression: {expression})")
        {
            Reason = reason;
            Expression = expression;
            Position = position;
        }

        /// <summary>What is wrong, without the position and the expression.</summary>
        public string Reason { get; }
        /// <summary>The expression that could not be parsed.</summary>
        public string Expression { get; }
        /// <summary>Where parsing failed: a zero-based index into the expression.</summary>
        public int Position { get; }
    }

    /// <summary>Thrown when evaluating a syntactically valid expression fails (unknown identifier, disallowed call, step budget exceeded...).</summary>
    public class ExpressionEvaluationException : Exception
    {
        /// <summary>The message combines the reason and the expression.</summary>
        public ExpressionEvaluationException(string reason, string expression, Exception? inner = null)
            : base($"{reason} (in expression: {expression})", inner)
        {
            Reason = reason;
            Expression = expression;
        }

        /// <summary>What went wrong, without the expression.</summary>
        public string Reason { get; }
        /// <summary>The expression that failed.</summary>
        public string Expression { get; }
    }
}
