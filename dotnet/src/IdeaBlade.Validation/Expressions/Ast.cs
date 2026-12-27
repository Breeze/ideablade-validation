using System.Collections.Generic;

namespace IdeaBlade.Validation.Expressions
{
    /// <summary>
    /// AST of the validation expression language: a side-effect-free subset of JavaScript expressions.
    /// Mirrors js/src/expressions/ast.ts.
    /// </summary>
    public abstract class ExpressionNode
    {
        internal ExpressionNode() { }
    }

    /// <summary>A string, number, boolean, <c>null</c> or <c>undefined</c>.</summary>
    public sealed class LiteralNode : ExpressionNode
    {
        /// <summary>string, double, bool, null or <see cref="Undefined.Value"/>.</summary>
        public object? Value { get; }
        /// <summary>Creates the node.</summary>
        public LiteralNode(object? value) { Value = value; }
    }

    /// <summary>A duration literal such as <c>18y</c> or <c>30d</c>, which can be added to or subtracted from a date.</summary>
    public sealed class DurationNode : ExpressionNode
    {
        /// <summary>How many units.</summary>
        public double Amount { get; }
        /// <summary>One of y, M, w, d, h, m, s.</summary>
        public string Unit { get; }
        /// <summary>Creates the node.</summary>
        public DurationNode(double amount, string unit) { Amount = amount; Unit = unit; }
    }

    /// <summary>A regular expression literal: <c>/^[A-Z]+$/i</c>.</summary>
    public sealed class RegexNode : ExpressionNode
    {
        /// <summary>The pattern, without the slashes.</summary>
        public string Pattern { get; }
        /// <summary>The flags after the closing slash; empty when there are none.</summary>
        public string Flags { get; }
        /// <summary>Creates the node.</summary>
        public RegexNode(string pattern, string flags) { Pattern = pattern; Flags = flags; }
    }

    /// <summary>
    /// A name: a variable of the scope, an arrow function's parameter, or a global such as <c>Math</c>.
    /// </summary>
    public sealed class IdentifierNode : ExpressionNode
    {
        /// <summary>The name.</summary>
        public string Name { get; }
        /// <summary>Creates the node.</summary>
        public IdentifierNode(string name) { Name = name; }
    }

    /// <summary>An array literal: <c>['US', 'CA']</c>.</summary>
    public sealed class ArrayNode : ExpressionNode
    {
        /// <summary>The array's items.</summary>
        public IReadOnlyList<ExpressionNode> Elements { get; }
        /// <summary>Creates the node.</summary>
        public ArrayNode(IReadOnlyList<ExpressionNode> elements) { Elements = elements; }
    }

    /// <summary>An object literal: <c>{ min: 1 }</c>.</summary>
    public sealed class ObjectNode : ExpressionNode
    {
        /// <summary>The properties, in source order.</summary>
        public IReadOnlyList<KeyValuePair<string, ExpressionNode>> Properties { get; }
        /// <summary>Creates the node.</summary>
        public ObjectNode(IReadOnlyList<KeyValuePair<string, ExpressionNode>> properties) { Properties = properties; }
    }

    /// <summary>Property access: <c>model.name</c>, <c>model['name']</c> or <c>model?.name</c>.</summary>
    public sealed class MemberNode : ExpressionNode
    {
        /// <summary>The expression the property is read from.</summary>
        public ExpressionNode Object { get; }
        /// <summary>The property: a string literal for <c>.name</c>, or the expression between the brackets.</summary>
        public ExpressionNode Property { get; }
        /// <summary>True for <c>model[name]</c>, false for <c>model.name</c>.</summary>
        public bool Computed { get; }
        /// <summary>True for <c>?.</c>.</summary>
        public bool Optional { get; }
        /// <summary>Creates the node.</summary>
        public MemberNode(ExpressionNode obj, ExpressionNode property, bool computed, bool optional)
        {
            Object = obj; Property = property; Computed = computed; Optional = optional;
        }
    }

    /// <summary>A function or method call: <c>model.name.trim()</c>.</summary>
    public sealed class CallNode : ExpressionNode
    {
        /// <summary>What is called: a name, or a <see cref="MemberNode"/> for a method.</summary>
        public ExpressionNode Callee { get; }
        /// <summary>The arguments.</summary>
        public IReadOnlyList<ExpressionNode> Arguments { get; }
        /// <summary>True for an optional call, <c>f?.()</c>.</summary>
        public bool Optional { get; }
        /// <summary>Creates the node.</summary>
        public CallNode(ExpressionNode callee, IReadOnlyList<ExpressionNode> args, bool optional)
        {
            Callee = callee; Arguments = args; Optional = optional;
        }
    }

    /// <summary>A constructor call: <c>new Date(2024, 0, 31)</c>.</summary>
    public sealed class NewNode : ExpressionNode
    {
        /// <summary>The name of the constructor. The evaluator only accepts <c>Date</c>.</summary>
        public string Callee { get; }
        /// <summary>The arguments.</summary>
        public IReadOnlyList<ExpressionNode> Arguments { get; }
        /// <summary>Creates the node.</summary>
        public NewNode(string callee, IReadOnlyList<ExpressionNode> args) { Callee = callee; Arguments = args; }
    }

    /// <summary>An operator with one operand: <c>!model.isActive</c>.</summary>
    public sealed class UnaryNode : ExpressionNode
    {
        /// <summary>One of <c>!</c>, <c>-</c>, <c>+</c>, <c>typeof</c>.</summary>
        public string Operator { get; }
        /// <summary>The operand.</summary>
        public ExpressionNode Argument { get; }
        /// <summary>Creates the node.</summary>
        public UnaryNode(string op, ExpressionNode argument) { Operator = op; Argument = argument; }
    }

    /// <summary>Arithmetic or a comparison: <c>model.total &gt; 100</c>.</summary>
    public sealed class BinaryNode : ExpressionNode
    {
        /// <summary>The operator, such as <c>+</c> or <c>===</c>.</summary>
        public string Operator { get; }
        /// <summary>The left operand.</summary>
        public ExpressionNode Left { get; }
        /// <summary>The right operand.</summary>
        public ExpressionNode Right { get; }
        /// <summary>Creates the node.</summary>
        public BinaryNode(string op, ExpressionNode left, ExpressionNode right) { Operator = op; Left = left; Right = right; }
    }

    /// <summary>
    /// A logical operator. The right operand is only evaluated when the left one doesn't decide the result.
    /// </summary>
    public sealed class LogicalNode : ExpressionNode
    {
        /// <summary>One of <c>&amp;&amp;</c>, <c>||</c>, <c>??</c>.</summary>
        public string Operator { get; }
        /// <summary>The left operand.</summary>
        public ExpressionNode Left { get; }
        /// <summary>The right operand.</summary>
        public ExpressionNode Right { get; }
        /// <summary>Creates the node.</summary>
        public LogicalNode(string op, ExpressionNode left, ExpressionNode right) { Operator = op; Left = left; Right = right; }
    }

    /// <summary>A conditional expression: <c>test ? consequent : alternate</c>.</summary>
    public sealed class ConditionalNode : ExpressionNode
    {
        /// <summary>The condition.</summary>
        public ExpressionNode Test { get; }
        /// <summary>The result when the condition is truthy.</summary>
        public ExpressionNode Consequent { get; }
        /// <summary>The result when it is falsy.</summary>
        public ExpressionNode Alternate { get; }
        /// <summary>Creates the node.</summary>
        public ConditionalNode(ExpressionNode test, ExpressionNode consequent, ExpressionNode alternate)
        {
            Test = test; Consequent = consequent; Alternate = alternate;
        }
    }

    /// <summary>An arrow function, as passed to array methods: <c>(line) =&gt; line.quantity &gt; 0</c>.</summary>
    public sealed class ArrowNode : ExpressionNode
    {
        /// <summary>The names of the parameters.</summary>
        public IReadOnlyList<string> Parameters { get; }
        /// <summary>The expression the function returns.</summary>
        public ExpressionNode Body { get; }
        /// <summary>Creates the node.</summary>
        public ArrowNode(IReadOnlyList<string> parameters, ExpressionNode body) { Parameters = parameters; Body = body; }
    }

    /// <summary>Wraps an optional chain so a nullish short-circuit yields undefined for the whole chain.</summary>
    public sealed class ChainNode : ExpressionNode
    {
        /// <summary>The whole chain.</summary>
        public ExpressionNode Expression { get; }
        /// <summary>Creates the node.</summary>
        public ChainNode(ExpressionNode expression) { Expression = expression; }
    }

    /// <summary>The JavaScript <c>undefined</c> value inside the expression interpreter.</summary>
    public sealed class Undefined
    {
        /// <summary>The only instance.</summary>
        public static readonly Undefined Value = new Undefined();
        private Undefined() { }
        /// <summary>Returns <c>undefined</c>.</summary>
        public override string ToString() => "undefined";
    }
}
