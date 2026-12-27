# Expression language

Validator `condition`s, model `condition`s and the `expression` validator use a small, **side-effect-free subset of JavaScript expressions**. A safe interpreter evaluates them; `eval`/`Function` are never used, so they work under a strict Content-Security-Policy. The TypeScript and .NET implementations share one grammar and one conformance suite ([`spec/expression-conformance.json`](https://github.com/Breeze/ideablade-validation/blob/main/spec/expression-conformance.json)).

See [security.md](security.md) for the rationale.

## Variables

| Where | Variables |
|---|---|
| Rule `condition` | `model`, `value` (the property value, or the model for model-level rules), `context` (the rule's context), `isClient`, `isServer`, plus the expression scope |
| `expression` validator | same as above |
| Model `condition` (entity store validation) | `model`, `entityInfos`, `findEntity(id, type)`, `context`, `isClient`, `isServer`, plus the expression scope |

The expression scope is made up of:

- `store(entityType)`, which returns the entities of a type. It's available when validating an entity store, when `options.store` is passed, or with `installBreezeValidators`.
- Functions/values registered globally: `expressionScope` (TS options), `provideExpressionScope` (Angular), `ExpressionScope` (.NET).
- Per-call `options.expressionScope`.

> **In TempHire:** the rules in [`validation.metadata.json`](https://github.com/Breeze/temphire.server/blob/main/TempHire.Server/Validation/validation.metadata.json) use `store(type)` across entities, `store('Address').some(a => a.staffingResourceId === model.id)`, and a [duration](#dates-and-durations), `model.dateOfBirth + 18y <= model.hireDate`, for an age check. The client gets `store` from its unit of work's entity store, and the server from the store it builds for each save ([Validating a save](dotnet.md#validating-a-save)).

## Supported syntax

| Feature | Examples |
|---|---|
| Literals | `1`, `1.5`, `1_000`, `0x1F`, `'text'`, `"text"`, `` `text` `` (no `${}`), `true`, `false`, `null`, `undefined` |
| Regex literals | `/^\d{5}$/.test(value)`, `value.replace(/,/g, '')` |
| Arrays / objects | `[1, 2, 3].includes(value)`, `{ a: 1 }.a` |
| Property access | `model.address.city`, `model['first name']`, `model.tags[0]`, `model.tags.length` |
| Optional chaining | `model.address?.city`, `items.find(i => i.id === 1)?.name`, `fn?.()` |
| Arithmetic | `+ - * / %`, unary `- + !` |
| Comparison | `=== !== == != < <= > >=` (JavaScript semantics, including `==` coercion) |
| Logical | `&& || ??` |
| Conditional | `a ? b : c` |
| `typeof` | `typeof model.x === 'string'` (`typeof undeclared` → `'undefined'`) |
| Arrow functions (as callbacks) | `model.items.some(i => i.qty > 0)`, `(a, b) => a + b`. Nesting of calls is limited to 64 levels. |
| `new Date(...)` | `new Date(model.year, model.month - 1, model.day) < Date.now()` |
| Durations (date arithmetic) | `model.dateOfBirth + 18y <= model.hireDate`, `model.dueDate - 2w`, `new Date() + 30d`. See [Dates and durations](#dates-and-durations). |

### Dates and durations

A whole number followed by a unit is a **duration**: `18y`, `6M`, `2w`, `30d`, `12h`, `15m`, `90s`. Add it to or subtract it from a date to get another date, the way the range validators' relative bounds work (`today-18y`, see [validators.md](validators.md#range-bounds)):

```js
model.dateOfBirth + 18y <= model.hireDate        // at least 18 years old when hired
model.endDate <= model.startDate + 1y            // at most a year long
model.reminder >= model.dueDate - 2w
new Date() - 18y >= model.dateOfBirth            // now minus 18 years
```

| Unit | Meaning |
|---|---|
| `y` | years |
| `M` | months (upper case) |
| `w` | weeks |
| `d` | days |
| `h` | hours |
| `m` | minutes (lower case) |
| `s` | seconds |

- **Calendar units** (`y`, `M`, `w`, `d`) move the date in local time and keep the time of day. A day the target month doesn't have becomes its last day: Jan 31 + `1M` is Feb 29 (or 28), and Feb 29 + `1y` is Feb 28, as in .NET's `AddMonths`. **Time units** (`h`, `m`, `s`) add elapsed time.
- **A missing date gives `undefined`**: `model.dateOfBirth + 18y` is `undefined` when there's no date of birth, and comparisons with `undefined` are false. A rule that needs the date should say so in its `condition` (`model.dateOfBirth && model.hireDate`) or use the `required` validator.
- **Only dates take durations.** `date + 18y`, `18y + date` and `date - 18y` work. Anything else is an evaluation error: a duration with a number or a string (write `new Date(model.text) + 1d` for a date string), two durations together, `-18y`, or a duration in a comparison. Amounts are whole numbers up to 1,000,000,000 (`1.5d` is a syntax error; write `36h`), and the unit follows the number without a space.
- A duration is not JavaScript: `18y` is a syntax error there. Expressions that use durations run only in this evaluator, on both the client and the server.

### Rejected at parse time

Statements and `;`, assignment (`=`, `+=`, `++`), `function`, block-bodied arrows (`x => { … }`), `this`, `new` (except `Date`), `delete`, `void`, `in`, `instanceof`, spread (`...`), `eval`, `arguments`, template interpolation, and the `__proto__` object key.

### Globals

| Global | Members |
|---|---|
| `Math` | `abs acos asin atan atan2 cbrt ceil cos exp floor hypot log log10 log2 max min pow round sign sin sqrt tan trunc` and the constants. `Math.random` is not available, so evaluation stays deterministic. |
| `Date` | `Date.now()`, `Date.parse()`, `Date.UTC()`, `new Date(...)` |
| `Number` | `Number(x)`, `isFinite isInteger isNaN isSafeInteger parseFloat parseInt MAX_SAFE_INTEGER MIN_SAFE_INTEGER EPSILON` |
| `String`, `Boolean` | conversion calls `String(x)`, `Boolean(x)` |
| `Array` | `Array.isArray` |
| `Object` | `Object.keys`, `Object.values`, `Object.entries` |
| functions | `parseInt`, `parseFloat`, `isNaN`, `isFinite`; constants `NaN`, `Infinity` |

### Callable methods

| Receiver | Methods |
|---|---|
| string | `at charAt charCodeAt codePointAt concat endsWith includes indexOf lastIndexOf localeCompare match normalize padEnd padStart replace replaceAll search slice split startsWith substring substr toLocaleLowerCase toLocaleUpperCase toLowerCase toString toUpperCase trim trimEnd trimStart valueOf` |
| array | `at concat every filter find findIndex findLast findLastIndex flat flatMap includes indexOf join lastIndexOf map reduce reduceRight slice some toReversed toSorted toString` |
| number | `toFixed toPrecision toString toLocaleString valueOf` |
| boolean | `toString valueOf` |
| Date | the `get*` methods, `toISOString toJSON toDateString toTimeString toString toUTCString toLocale*String valueOf` |
| RegExp | `test toString` |
| other objects | only the names you pass in `allowedMethods` |

Functions in the expression scope can always be called by name: `store('Order')`, `isWeekend(model.date)`.

## Customizing

```ts
import { SafeExpressionEvaluator, createValidationService } from 'ideablade-validation';

const service = createValidationService({
  metadata,
  expressionScope: { today: () => new Date(), isWeekend: (d: Date) => [0, 6].includes(d.getDay()) },
  expressionEvaluator: new SafeExpressionEvaluator({
    allowedMethods: ['getProperty'], // e.g. allow entity.getProperty('x') on Breeze entities
    maxSteps: 50_000,
  }),
});
```

To use a different language entirely (JSONLogic, CEL, …), implement `ExpressionEvaluator` (TS) or `IExpressionEvaluator` (.NET):

```ts
const jsonLogicEvaluator: ExpressionEvaluator = {
  evaluate: (expression, scope) => jsonLogic.apply(JSON.parse(expression), scope),
};
```

## Authoring tools

Check expressions when they're saved, not when they run:

```ts
import { checkExpression } from 'ideablade-validation';

const result = checkExpression(rule.condition);
if (!result.valid) {
  showError(`${result.error.reason} at position ${result.error.position}`);
}
```

## Differences from full JavaScript

- **Unknown identifiers** throw (as in JS); unknown *properties* evaluate to `undefined` (as in JS).
- **Arrow functions** can only be called or passed as callbacks; they can't be assigned or read as properties.
- **Optional chaining short-circuits the whole chain** (`a?.b.c` is `undefined` when `a` is nullish), as in JS.
- **Durations** (`18y`, `30d`) are an addition; see [Dates and durations](#dates-and-durations).
- **Dates:** two `Date` objects are never `===` (on both platforms, as in JS). Use `getTime()` to compare instants. Relational operators (`<`, `>`) compare by time.
- **.NET only:** CLR numbers become `double`, enums become their names, and Guids become strings. See [dotnet.md](dotnet.md#expressions-on-the-server).
