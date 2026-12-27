# Metadata reference

Metadata is JSON: the rules, per model type and property. Each rule names the **validator** that enforces it (`required`, `range`, `expression`, or one of your own) and gives it settings, a message, an id, and when it applies. It's usually generated on the server or authored per feature, and the TypeScript and .NET libraries read the same format. A JSON Schema is in [`spec/validation-metadata.schema.json`](https://github.com/Breeze/ideablade-validation/blob/main/spec/validation-metadata.schema.json); reference it with `$schema` for editor completion and checking (see [Referencing the schema](#referencing-the-schema)):

```json
{
  "$schema": "https://raw.githubusercontent.com/Breeze/ideablade-validation/main/spec/validation-metadata.schema.json",
  "global": {
    "rules": ["breeze"]
  },
  "Person": {
    "properties": {
      "firstName": { "displayName": "First name", "required": true, "maxLength": 50 },
      "email":     { "displayName": "E-mail", "rules": ["email"] },
      "birthDate": {
        "displayName": "Date of birth",
        "rules": [{ "validator": "dateRange", "context": { "minValue": "now-120y", "maxValue": "today" } }]
      }
    }
  },
  "Employee": {
    "extends": "Person",
    "condition": "!model.isTerminated",
    "rules": [
      {
        "validator": "expression",
        "id": "END_AFTER_START",
        "context": {
          "expression": "model.endDate == null || model.endDate > model.startDate",
          "messageTemplate": "End date must be after start date"
        }
      }
    ],
    "properties": {
      "employeeNo": {
        "displayName": "Employee #",
        "rules": [
          { "group": "hire", "rules": ["required", { "validator": "unique" }] }
        ]
      },
      "phone": {
        "rules": [{ "validator": "phone", "condition": "model.country === 'US'" }]
      },
      "login": {
        "rules": [{ "validator": "loginAvailable", "async": true }]
      }
    }
  }
}
```

**Comments.**  The top level, `global`, and every model, property, rule and group may have a `$comment`: a string, or an array of strings for one paragraph each. It is for the people who maintain the rules, to say why a rule exists or where else it is enforced. The schema allows it, and validating ignores it, like `$schema`.

Property names in the metadata are camelCase, as JavaScript objects name them. On .NET, a [naming convention](dotnet.md#property-names) maps them to PascalCase CLR properties.

The global `breeze` rule in this example comes from the optional [Breeze integration](breeze.md). Without Breeze, leave it out, or use your own data layer's validator instead ([Integrating your data layer](concepts.md#integrating-your-data-layer)).

> **In TempHire:** [`validation.metadata.json`](https://github.com/Breeze/temphire.server/blob/main/TempHire.Server/Validation/validation.metadata.json) is the metadata of a real app: U.S. addresses, phone number formats, rates, dates, and rules across entities such as "a staffing resource has at least one address" (`store('Address')`) and "is at least 18 years old when hired" (`propertyNames`). The client adds metadata for its own view models in [`client-validation-metadata.ts`](https://github.com/Breeze/temphire.angular/blob/master/client/src/app/core/validation/client-validation-metadata.ts).

## Referencing the schema

Point `$schema` at the schema by URL, as in the example above. A URL needs no installed package, so it also works in a project without `node_modules`, such as a .NET-only one, and Visual Studio loads it without the error described below.

- **Pin it to the version you use.** `main` follows the library as it changes; in the URL, replace `main` with the commit or tag your packages were built from, so the editor checks the same rules the packages run. Move it when you update the packages.
- **The npm package ships the schema too**, at `ideablade-validation/schema/validation-metadata.schema.json`, and a relative path to it (`../node_modules/ideablade-validation/schema/validation-metadata.schema.json`) keeps it in step with the installed package without a URL to maintain. But Visual Studio 2026 reports "Error loading schema" in the Output window's JSON pane for such a path, even though it then uses the schema, and the path only works where that `node_modules` is.

The loaders ignore `$schema`; it is for editors only.

> **In TempHire:** [`validation.metadata.json`](https://github.com/Breeze/temphire.server/blob/main/TempHire.Server/Validation/validation.metadata.json) links the schema by URL, pinned to the commit of the library version it uses. The server is a submodule of both clients and is also opened on its own, so a path into a client's `node_modules` would not always lead anywhere.

## Editing metadata in the editor

[IdeaBlade Validation Editor](https://github.com/Breeze/ideablade-validation-editor) is a desktop app (Electron) for writing this metadata through forms instead of by hand. Installers for Windows, macOS and Linux are in its [latest release](https://github.com/Breeze/ideablade-validation-editor/releases/latest).

- **Where the metadata lives:** JSON files; a `ModelValidationMetadataMap` object in a TypeScript file, such as TempHire's `client-validation-metadata.ts`; or a JSON string in a C# file, for `AddMetadataJson`. Several files open side by side, and the editor checks them together, as the library merges several metadata maps. Saving a TS or C# file rewrites only the metadata object or string.
- **Checks as you type:** the schema, and this library itself: rules with unknown validators, expressions that don't parse, `from` and `extends` that lead nowhere, and [error keys](#error-keys) that two rules would share.
- **Older files:** metadata in the format before 0.4.0 (`validators` and `name`) is migrated when the editor opens it; it lists the files it migrated, and you save them. See [Metadata before 0.4.0](#metadata-before-040).
- **Real names instead of free text:** it reads model types and properties from Breeze metadata and from TypeScript and C# view models and DTOs, and your application's own validators (with the context settings they read) and expression functions. It offers them in the forms and in code completion for [expressions](expressions.md), and warns about names it doesn't know.
- **Try it:** validate a sample object against the rules as they are.
- **The rules in plain English:** File → Print Rules (or Export Rules as HTML or PDF) writes every open metadata file as a document for people who don't read JSON or code, such as the people who decide on the rules. Each rule is one statement, such as "Date of birth must be on or before today" or "State must be given, only if Country is 'US'", with its message and its [error key](#error-keys) as the rule's ID. A `pattern` is explained step by step. An `expression` is described by its `$comment`, else its message, with the expression itself below.

## Top level

| Key | Meaning |
|---|---|
| `global` | `{ "rules": [...] }`. These model-level rules apply to **every** model type, including types with no entry of their own. |
| *model type* | A model entry (below). The key is the model type name. |

You can supply several metadata documents. Entries for the same model type are **merged**:

- rule lists are concatenated;
- properties with the same name are merged (their rules are concatenated);
- scalar settings (`displayName`, `required`, `extends`, `condition`, …) take the last value.

This lets a feature module add rules to a shared model.

## Model entry

| Key | Meaning |
|---|---|
| `extends` | Inherit from another model type. Inherited items are the parent's rules (which already include the globals, so nothing is duplicated) and its properties. |
| `condition` | Expression. When validating an **entity store**, models where this is falsy are skipped entirely. Variables: `model`, `entityInfos`, `findEntity(id, type)`, `store(type)`, `isClient`, `isServer`. If missing, the parent's condition applies. |
| `rules` | Model-level rules. Their validators receive the **whole model** as `value`. Their errors are about the properties they name (`propertyNames`, below), or about the model as a whole. |
| `properties` | Map of property name → property entry. |

## Property entry

| Key | Meaning |
|---|---|
| `from` | Inherit the rules of another model type's property, from this metadata and from the registered rule sources: `"Customer"` for the property of the same name, `"Customer.email"` for another one. See [Inheriting a property's rules](#inheriting-a-propertys-rules-from). |
| `displayName` | Used in messages as `%displayName%`. If missing, the property name is used. |
| `required` | Shorthand for the rule `{ "validator": "required", "id": "REQUIRED" }`. Not added if an ungrouped rule with the `required` validator is already listed. |
| `minLength` / `maxLength` | Shorthands for rules with the `minLength` / `maxLength` validators (ids `MIN_LENGTH` / `MAX_LENGTH`). |
| `rules` | Property rules. Their validators receive the property's value. |

## Rule entry

A rule can be a validator's name (`"email"`), for a rule with that validator's defaults, or an object:

| Key | Meaning |
|---|---|
| `validator` | The registered validator that enforces the rule. Required. |
| `id` | Stable identifier of the rule, reported as `ValidationError.id`. Useful for mapping errors to help topics, or for suppressing specific rules. A model-level rule's id is also part of its error key ([Error keys](#error-keys)). |
| `context` | The validator's settings for this rule (`minValue`, `expression`, …) plus `messageTemplate` / `displayName` overrides. |
| `async` | `true` selects the asynchronous validator registered under the `validator` name. |
| `condition` | Expression. The rule only applies when it's truthy. Variables: `model`, `value`, `context`, `isClient`, `isServer`, plus the expression scope. |
| `propertyNames` | For a model-level rule: the properties its errors are about, such as `["startDate", "endDate"]` for a rule comparing them. Reported as `ValidationError.propertyNames`; forms show the error on each of those fields ([concepts.md](concepts.md#rules-that-span-properties)). |

## Groups

```json
{ "group": "submit", "rules": ["required", { "validator": "range", "context": { "minValue": 1 } }] }
```

Grouped rules run by default, in the service and in the form integrations. To select groups, pass a rule filter:

```ts
service.validateModelSync(order, 'Order', { ruleFilter: ({ group }) => !group || group === 'submit' });
```

A rule filter gets the rule itself, with its property and the model type being validated; see [Rule filters](concepts.md#rule-filters).

The form integrations also take a `group` (`validationGroup` on Angular's template-driven forms): only that group's rules run, not those without a group. To run both, pass the rule filter above instead: every form integration takes one (`validationRuleFilter` on template-driven forms). To run a group's rules together with the ungrouped global ones, such as a global `breeze` rule that checks the schema's constraints, use `isGlobal`: `ruleFilter: ({ group, isGlobal }) => group === 'submit' || (isGlobal && !group)`.

The group becomes part of the error key: `required_submit_quantity`. To filter errors by group, use `ValidationError.group` (`Group` in .NET), undefined for an ungrouped rule: `errors.filter((e) => e.group === 'submit')`. `ValidationError.rule` is the whole rule the error came from (its `id`, `validator`, `condition`, property and model type).

## Error keys

Each error has a key (`ValidationError.key`, `Key` in .NET), the same on the client and the server. Errors are told apart by it: Angular's reactive and template-driven forms key a control's errors by it, Signal Forms use it as the error's `kind`, error visibility remembers a new model's first errors by it ([concepts.md](concepts.md#showing-errors-error-visibility)), and templates can `track` errors by it. So two errors about one model must not share a key: a form would keep one of them, and error visibility could hide the other.

| Rule | Key | Example |
|---|---|---|
| Property rule | `validator[_group]_property` | `required_firstName`, `required_submit_quantity` |
| Model-level rule with an `id` | `validator[_group]_id` | `expression_END_AFTER_START` |
| Model-level rule without an `id` | `validator[_group]` | `expression` |

Two rules share a key when they have the same validator and group and are either model-level rules without an `id` (or with the same one), or rules on the same property: a property rule's `id` is not part of its key, so two `expression` rules on `city` are both `expression_city`. Give model-level rules an `id`; put a second rule with the same validator on a property in another group, or combine the two into one rule. `ValidationError.id` is the metadata's `id` (or the key when there is none), for telling such errors apart in code. Validators that report several errors name each one themselves, such as `breeze` (`maxLength_name`, see [breeze.md](breeze.md)) and the .NET data annotations (`required_city`).

**Both checked, in two places:**

- **Before a model type is first validated**, the service compares the keys of its rules as they run: from every metadata map, the global rules, `extends` and `from`. A clash throws `ValidationConfigurationError` (`ValidationConfigurationException` in .NET), naming the key and the rules, for example `'expression' (model-level: 'expression', model-level: 'expression')`. It's checked again after the metadata changes. Two rules that both have a `condition` are not compared, since they may never apply together (`required` when a setting is on, and `required` when it is off).
- **After each validation**, two errors about one model with the same key are reported to `onDuplicateErrorKey` (`OnDuplicateErrorKey` in .NET, a service option). That catches what the metadata can't show: two conditional rules that do apply together, and a validator that names its own errors reporting a key a metadata rule reports too, such as `required: true` on a property that `breeze` or a `[Required]` annotation already requires. By default it warns once per model type and key, with `console.warn` (`Trace.TraceWarning` in .NET). Pass your own handler to log it elsewhere, or to throw in tests:

```ts
createValidationService({ metadata, onDuplicateErrorKey: ({ modelType, key }) => { throw new Error(`${modelType}: ${key} twice`); } });
```

## Inheriting a property's rules (`from`)

A view model, or a form model, often edits some properties of another model. For example, a dialog edits a copy of a person's names and assigns them to the `Person` when it closes. `from` lets each of its properties follow the rules of the corresponding `Person` property, without restating them:

```json
{
  "Person": {
    "properties": {
      "firstName": { "displayName": "First name", "required": true, "maxLength": 50 },
      "lastName":  { "displayName": "Last name", "required": true, "maxLength": 50 }
    }
  },
  "PersonName": {
    "properties": {
      "firstName": { "from": "Person" },
      "surname":   { "from": "Person.lastName" }
    }
  }
}
```

`PersonName.firstName` now has the rules of `Person.firstName`, so an empty value reports `First name is required`, and a long one `First name must be at most 50 characters`. `PersonName.surname` has those of `Person.lastName`.

**Which property:** `"from": "Person"` takes the property of the same name. `"from": "Person.lastName"` names it explicitly, for a property that's called differently.

### Where the inherited rules come from

`from` looks the referenced property up in two places and combines what it finds:

1. **The validation metadata**, as in the example above. If the metadata has an entry for `Person.firstName`, its rules and `displayName` are inherited. This includes rules that entry gets through its own `from`, so chains work.
2. **The registered [rule sources](concepts.md#rule-sources)**, for rules that live outside the metadata. With `breezeRuleSource` registered, for example, `"from": "Person"` also picks up the `[Required]` and `[StringLength]` rules Breeze gets from the server model. That works even when `Person` has no metadata entry at all ([breeze.md](breeze.md#rules-for-view-models-breezerulesource)).

Either one is enough. When both know the property, you get the rules of both: first the rule sources', then the metadata's, then the property's own settings. A reference that neither knows is an error.

### What's inherited, and what isn't

- **Inherited:** the referenced property's rules, with their groups and conditions, and its `displayName`.
- **Not inherited:** the referenced *model's* other properties and its model-level rules. That's the difference from `extends`, which brings in every rule of `Person`, including rules for fields the view model doesn't have.
- **Your own settings go on top.** Anything else in the entry is added after the inherited rules: more `rules`, groups, rules with async validators. A `displayName` replaces the inherited one. A `required`, `minLength` or `maxLength` shorthand replaces an inherited shorthand from the metadata. A rule that comes from a rule source stays, though, so a `maxLength` stricter than Breeze's adds a second check.
- **You can only add, not remove.** To skip an inherited rule for a particular validation, filter it out with a `ruleFilter`.
- **Conditions and expressions** that come with the inherited rules run against *this* model. A rule that reads `model.x` sees this model's `x`, or `undefined` if it has none.
- **Errors:** a reference that neither the metadata nor any rule source knows, and a circular chain, both throw a `ValidationConfigurationError` when the property is first validated.

> **In TempHire:** the name editor's `ResourceName` inherits each name's rules with `"from": "StaffingResource"` ([`client-validation-metadata.ts`](https://github.com/Breeze/temphire.angular/blob/master/client/src/app/core/validation/client-validation-metadata.ts)). `StaffingResource` has no metadata entry for its names: the rules come from Breeze, through `breezeRuleSource`.

## Message templates

`%name%` placeholders are replaced from the error context, and dotted paths work: `%model.number%`. Placeholders that are always available are `%displayName%`, `%propertyName%`, `%value%`, `%modelType%`, `%validatorName%`, plus everything in the validator's `context`.

## Metadata before 0.4.0

Up to 0.3, the rule lists were called `validators`, and a rule named its validator with `name`:

```json
{ "global": { "validators": ["breeze"] }, "Person": { "properties": { "email": { "validators": [{ "name": "email" }] } } } }
```

Since 0.4.0 they are `rules` and `validator`; nothing else changed. The libraries no longer read the old format: loading it throws `ValidationConfigurationError` (`ValidationConfigurationException` in .NET), naming the model type and property. To migrate, open the files in [IdeaBlade Validation Editor](#editing-metadata-in-the-editor), which converts JSON, TypeScript and C# metadata when it opens them, and save them. By hand, rename every `validators` key to `rules`, and `name` to `validator` in each rule object.

## Loading metadata at runtime

```ts
const metadata = await fetch('/api/validation-metadata').then((r) => r.json());
service.validationMetadata.setMetadata(metadata); // or addMetadata(...)
```

Entity-store validations that are running re-validate automatically (`metadataChanged$`).

On .NET, load from files, streams, strings or objects: see [dotnet.md](dotnet.md).
