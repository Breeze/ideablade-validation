/**
 * AST for the validation expression language: a side-effect-free subset of JavaScript expressions.
 * See docs/expressions.md for the full grammar.
 */
import type { DurationUnit } from './duration.js';

export type { DurationUnit };

/** Any node of a parsed expression. The `type` property tells them apart. */
export type ExpressionNode =
  | LiteralNode
  | DurationNode
  | RegexNode
  | IdentifierNode
  | ArrayNode
  | ObjectNode
  | MemberNode
  | CallNode
  | NewNode
  | UnaryNode
  | BinaryNode
  | LogicalNode
  | ConditionalNode
  | ArrowNode
  | ChainNode;

/** A string, number, boolean, `null` or `undefined`. */
export interface LiteralNode {
  /** Tells the node types apart. */
  type: 'Literal';
  /** The literal's value. */
  value: string | number | boolean | null | undefined;
}

/** A duration literal such as `18y` or `30d`, which can be added to or subtracted from a date. */
export interface DurationNode {
  /** Tells the node types apart. */
  type: 'Duration';
  /** How many units. */
  amount: number;
  /** The unit, such as `y` for years. */
  unit: DurationUnit;
}

/** A regular expression literal: `/^[A-Z]+$/i`. */
export interface RegexNode {
  /** Tells the node types apart. */
  type: 'Regex';
  /** The pattern, without the slashes. */
  pattern: string;
  /** The flags after the closing slash; empty when there are none. */
  flags: string;
}

/** A name: a variable of the scope, an arrow function's parameter, or a global such as `Math`. */
export interface IdentifierNode {
  /** Tells the node types apart. */
  type: 'Identifier';
  /** The name. */
  name: string;
}

/** An array literal: `['US', 'CA']`. */
export interface ArrayNode {
  /** Tells the node types apart. */
  type: 'Array';
  /** The array's items. */
  elements: ExpressionNode[];
}

/** An object literal: `{ min: 1 }`. */
export interface ObjectNode {
  /** Tells the node types apart. */
  type: 'Object';
  /** The properties, in source order. */
  properties: {
    /** The property name. */
    key: string;
    /** The value. */
    value: ExpressionNode;
  }[];
}

/** Property access: `model.name`, `model['name']` or `model?.name`. */
export interface MemberNode {
  /** Tells the node types apart. */
  type: 'Member';
  /** The expression the property is read from. */
  object: ExpressionNode;
  /** The property: a string literal for `.name`, or the expression between the brackets. */
  property: ExpressionNode;
  /** True for `model[name]`, false for `model.name`. */
  computed: boolean;
  /** True for `?.`. */
  optional: boolean;
}

/** A function or method call: `model.name.trim()`. */
export interface CallNode {
  /** Tells the node types apart. */
  type: 'Call';
  /** What is called: a name, or a {@link MemberNode} for a method. */
  callee: ExpressionNode;
  /** The arguments. */
  args: ExpressionNode[];
  /** True for an optional call, `f?.()`. */
  optional: boolean;
}

/** A constructor call: `new Date(2024, 0, 31)`. */
export interface NewNode {
  /** Tells the node types apart. */
  type: 'New';
  /** The name of the constructor. The evaluator only accepts `Date`. */
  callee: string;
  /** The arguments. */
  args: ExpressionNode[];
}

/** The operators of a {@link UnaryNode}. */
export type UnaryOperator = '!' | '-' | '+' | 'typeof';

/** An operator with one operand: `!model.isActive`. */
export interface UnaryNode {
  /** Tells the node types apart. */
  type: 'Unary';
  /** The operator. */
  operator: UnaryOperator;
  /** The operand. */
  argument: ExpressionNode;
}

/** The operators of a {@link BinaryNode}. */
export type BinaryOperator =
  | '+' | '-' | '*' | '/' | '%'
  | '<' | '<=' | '>' | '>='
  | '==' | '!=' | '===' | '!==';

/** Arithmetic or a comparison: `model.total > 100`. */
export interface BinaryNode {
  /** Tells the node types apart. */
  type: 'Binary';
  /** The operator. */
  operator: BinaryOperator;
  /** The left operand. */
  left: ExpressionNode;
  /** The right operand. */
  right: ExpressionNode;
}

/** The operators of a {@link LogicalNode}. */
export type LogicalOperator = '&&' | '||' | '??';

/** A logical operator. The right operand is only evaluated when the left one doesn't decide the result. */
export interface LogicalNode {
  /** Tells the node types apart. */
  type: 'Logical';
  /** The operator. */
  operator: LogicalOperator;
  /** The left operand. */
  left: ExpressionNode;
  /** The right operand. */
  right: ExpressionNode;
}

/** A conditional expression: `test ? consequent : alternate`. */
export interface ConditionalNode {
  /** Tells the node types apart. */
  type: 'Conditional';
  /** The condition. */
  test: ExpressionNode;
  /** The result when the condition is truthy. */
  consequent: ExpressionNode;
  /** The result when it is falsy. */
  alternate: ExpressionNode;
}

/** An arrow function, as passed to array methods: `(line) => line.quantity > 0`. */
export interface ArrowNode {
  /** Tells the node types apart. */
  type: 'Arrow';
  /** The names of the parameters. */
  params: string[];
  /** The expression the function returns. */
  body: ExpressionNode;
}

/** Wraps an optional chain (`a?.b.c`) so that a nullish short-circuit yields `undefined` for the whole chain. */
export interface ChainNode {
  /** Tells the node types apart. */
  type: 'Chain';
  /** The whole chain. */
  expression: ExpressionNode;
}
