# ideablade-validation

A **cross-platform rules engine for validation**, in TypeScript and .NET. Define the rules once, in portable JSON metadata, and validate live data with them continuously, on the client and on the server.

This is the TypeScript package. The same metadata runs on .NET with the [`IdeaBlade.Validation`](https://www.nuget.org/packages/IdeaBlade.Validation) NuGet package. As with any 0.x version, the API may still change between minor versions.

```sh
npm i ideablade-validation rxjs
```

## Why

Many applications tie validation to the forms in their UI. Each form declares its own validators, so the rules for one entity end up spread across every screen that edits it, and they drift apart. And when the server has to enforce the same rules, they get written a second time.

IdeaBlade Validation puts the rules with the data instead. The rules for each type live in one place, a JSON metadata structure, which the client and the server share. Much of it doesn't need to be written by hand: a data framework such as Breeze already knows from the server model that a column holds at most 255 characters. Whenever the data changes, it is validated, and the UI shows the errors wherever they're relevant: in a form, but just as well in a list, a dashboard or a summary page that has no form at all.

## Features

- Rules live in **JSON metadata**: per model type, with property rules, model rules, groups, conditions and inheritance. A server can generate or serve it, and the client can load it at runtime.
- **Validators plug in by name** through dependency injection: Angular providers, React provider props, or .NET `IServiceCollection`.
- Validators can be **sync or async**. Async validators may return Observables or Promises, with a timeout.
- **Continuous validation** of live objects, up to whole entity stores, such as a Breeze `EntityManager`, an NgRx store or your own cache, including rules across entities ("a customer has at least one address").
- **Error visibility**: a new record is not all red before the user has typed anything. Its first errors show once the user gets to a field, errors the user causes show at once (also across fields), and everything shows on a save attempt.
- **No `eval`.** Conditions and expressions run in a safe, sandboxed expression interpreter that works under a strict Content Security Policy. The grammar is shared with the .NET package, and dates take durations: `model.dateOfBirth + 18y <= model.hireDate`.
- **Angular** (standalone providers, signals, reactive, template-driven and Signal Forms) and **React** (hooks) integrations, both optional peer dependencies.
- **Any data layer.** The core knows nothing about where your data comes from: Breeze, an ORM or REST client, NgRx, MobX, or plain objects. A ready-made **Breeze 3** integration ships with the package, built only on the core's public extension points, so any other persistence layer plugs in the same way ([Integrating your data layer](https://github.com/Breeze/ideablade-validation/blob/main/docs/concepts.md#integrating-your-data-layer)).

### Compared with Zod and other schema libraries

Zod, Yup, Valibot and similar libraries describe the shape of a value in TypeScript code, parse untrusted input against it and infer types from it. IdeaBlade Validation is for the business rules your data has to meet wherever it is edited: rules kept as data rather than code, run by TypeScript and .NET alike, against live objects as they change, with errors per property that the Angular and React integrations show in forms. Use a schema library to parse and type untrusted input; the two work well side by side ([the full comparison](https://github.com/Breeze/ideablade-validation#compared-with-zod-and-other-schema-libraries)).

## Entry points

| Import | Contents | Peer dependencies |
|---|---|---|
| `ideablade-validation` | Core: `createValidationService`, `ValidationService`, `ValidationMetadata`, validators, `SafeExpressionEvaluator`, `createEntityStore`, `ErrorVisibility` (which errors to show) | `rxjs ^7.4` |
| `ideablade-validation/angular` | `provideValidation`, `provideValidationScope`, tokens, `validationErrors`/`validationState` signals, `signalEntityStore`, `FormValidators` (reactive forms), `ValidationFormsDirectives` (template-driven forms), `provideErrorVisibility`, `injectErrorVisibility` | `@angular/core ≥17.1`, `@angular/forms` |
| `ideablade-validation/angular/signal-forms` | `validateWithMetadata` (Signal Forms), `shownErrors` | `@angular/core`, `@angular/forms` ≥22 |
| `ideablade-validation/react` | `ValidationProvider`, `useValidation`, `useValidationScope`, `useEntityStoreValidation`, `ValidationForm`, `useFieldValidation`, `ErrorVisibilityProvider`, `useShownErrors` | `react ≥18` |
| `ideablade-validation/breeze` | Optional ready-made Breeze integration: `breezeValidator`, `installBreezeValidators`, `validationErrorsOf`, `breezeEntityStore`, `breezeModelType`, `breezeRuleSource`, `breezeIsNew` | `breeze-client ≥3` |

The package is ESM-only and requires Node.js ≥ 22 for server-side use. The metadata JSON schema ships at `ideablade-validation/schema/validation-metadata.schema.json`; for referencing it from `$schema`, a URL works best ([Referencing the schema](https://github.com/Breeze/ideablade-validation/blob/main/docs/metadata.md#referencing-the-schema)).

## Quick start

```ts
import { createValidationService } from 'ideablade-validation';

const service = createValidationService({
  metadata: {
    Customer: {
      properties: {
        name:  { displayName: 'Name', required: true, maxLength: 50 },
        email: { displayName: 'E-mail', rules: ['email'] },
        creditLimit: { rules: [{ validator: 'range', context: { minValue: 0, maxValue: 100000 } }] },
      },
      rules: [{
        validator: 'expression',
        condition: "model.country === 'US'",
        context: { expression: 'model.zip != null', messageTemplate: 'US customers need a ZIP code' },
      }],
    },
  },
});

service.validateModelSync({ name: '', email: 'nope', country: 'US' }, 'Customer')
  .map((e) => e.errorMessage);
// ['US customers need a ZIP code', 'Name is required', 'E-mail is not a valid email address']
```

**Angular:**

```ts
providers: [provideValidation({ metadata })]   // with Breeze, e.g. also validators: [breezeValidator]
// then: inject(ValidationService), validationErrors(signal, 'Customer'), FormValidators, ValidationFormsDirectives
```

**React:**

```tsx
<ValidationProvider metadata={metadata}><App /></ValidationProvider>
// then: const { messagesFor, isValid } = useValidation(customer, 'Customer');
```

## Documentation

| Topic | |
|---|---|
| [Concepts](https://github.com/Breeze/ideablade-validation/blob/main/docs/concepts.md) | Architecture, context, groups, sync/async, and why RxJS |
| [Metadata reference](https://github.com/Breeze/ideablade-validation/blob/main/docs/metadata.md) | The JSON format |
| [Validators](https://github.com/Breeze/ideablade-validation/blob/main/docs/validators.md) | Built-in validators, and writing your own |
| [Expressions](https://github.com/Breeze/ideablade-validation/blob/main/docs/expressions.md) | The safe expression language |
| [Security](https://github.com/Breeze/ideablade-validation/blob/main/docs/security.md) | Why expressions run in a safe interpreter instead of `eval` |
| [Angular](https://github.com/Breeze/ideablade-validation/blob/main/docs/angular.md) · [React](https://github.com/Breeze/ideablade-validation/blob/main/docs/react.md) · [Breeze](https://github.com/Breeze/ideablade-validation/blob/main/docs/breeze.md) | Integrations |

**Metadata editor.** [IdeaBlade Validation Editor](https://github.com/Breeze/ideablade-validation-editor) is a desktop app for writing the metadata through forms instead of by hand, with the library's own checks, and for printing the rules in plain English or as PDF.

**Example app.** [TempHire](https://github.com/Breeze/temphire.angular) is a staffing app that uses the library end to end, in an [Angular](https://github.com/Breeze/temphire.angular) and a [React](https://github.com/Breeze/temphire.react) version sharing one .NET server.

Source, issues and the .NET package: https://github.com/Breeze/ideablade-validation
