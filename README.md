# IdeaBlade Validation

A **cross-platform rules engine for validation**, in TypeScript and .NET. Define the rules once, in portable JSON metadata, and validate live data with them continuously, on the client and on the server.

> **Version 0.4.1** ([release notes](https://github.com/Breeze/ideablade-validation/releases/tag/v0.4.1)).  The packages are published: [`ideablade-validation`](https://www.npmjs.com/package/ideablade-validation)
> on npm and [`IdeaBlade.Validation`](https://www.nuget.org/packages/IdeaBlade.Validation) on NuGet.
> As with any 0.x version, the API may still change between minor versions.

The framework works with **any persistence layer**: Breeze, an ORM or REST client, NgRx, MobX, or plain objects. Its core knows nothing about where your data comes from. It ships with a ready-made integration for Breeze, but that integration is built only on the core's public extension points, and any other data layer can be integrated just as easily ([Integrating your data layer](docs/concepts.md#integrating-your-data-layer)).

## Why this framework

Many applications tie validation to the forms in their UI. Each form declares its own validators, so the rules for one entity end up spread across every screen that edits it, and they drift apart. Angular's validation framework works this way too: it validates form controls, so data can only be validated when a form shows it.

We think validation belongs to the data, not to the UI. The rules for each type live in one central place, a JSON metadata structure, and the client and the server share them. Much of that metadata doesn't need to be written by hand at all. Data frameworks such as Breeze already derive validation rules from the server model and the database schema. If a column is `varchar(255)`, the 255-character limit should flow through the application as metadata, not be hardcoded as a validator in some form.

Validation should also be independent of how the data is shown. Whenever state changes, it is validated, and the UI simply surfaces the errors wherever they're relevant. That may be a form, but it may just as well be a dashboard, a list or a summary page that has no form at all.

So instead of scattering rules across forms, or writing them twice, once for the front end and again for the back end, IdeaBlade Validation keeps them in one place, as data. It is a rules engine for validation that doesn't care about your data layer: sync and async rules, a safe expression language that works under a strict Content Security Policy, and continuous validation in both TypeScript and .NET.

### Compared with Zod and other schema libraries

[Zod](https://zod.dev), Yup, Valibot and similar libraries are excellent at what they are built for: describing the shape of a value in TypeScript code, parsing untrusted input against it at an API boundary, and inferring TypeScript types from it. IdeaBlade Validation solves a different problem: the rules of your domain, shared across a whole application stack.

| | Schema libraries such as Zod | IdeaBlade Validation |
|---|---|---|
| Where the rules live | TypeScript code | JSON metadata: data, which a server can generate or serve, and the client can load at runtime |
| Platforms | TypeScript; a .NET server needs its own copy of the rules | TypeScript and .NET, running the same metadata |
| What is validated | A value, when you parse it | Live objects as they change, up to whole entity stores, including rules across entities ("a customer has at least one address") |
| Conditions and expressions | Code you write in the schema | A safe expression language in the metadata, with no `eval` |
| Result | A parsed, typed value, or an error | Errors per property and per model, which the Angular and React integrations show in forms, with [error visibility](docs/concepts.md#showing-errors-error-visibility) so a new record isn't all red at once |
| TypeScript types | Inferred from the schema | Not generated: your models keep their own types |

Use a schema library to parse and type untrusted input. Use IdeaBlade Validation for the business rules your data has to meet wherever it is edited, in the browser and on the server. The two work well side by side.

## Features

- Rules live in **JSON metadata**: per model type, with property rules, model rules, groups, conditions and inheritance. The same metadata runs in the browser and on the server.
- **Validators plug in by name** through dependency injection: Angular providers, React provider props, or .NET `IServiceCollection`.
- Validators can be **sync or async**. Async validators may return Observables, Promises or Tasks, with a timeout.
- **Error visibility**: a new record is not all red before the user has typed anything. Its first errors show once the user gets to a field, errors the user causes show at once (also across fields), and everything shows on a save attempt.
- **Continuous validation** of whole entity stores, such as a Breeze `EntityManager`, an NgRx store or your own cache, that re-validates as entities change.
- **No `eval`.** Conditions and expressions run in a safe, sandboxed expression interpreter that works under a strict CSP. One grammar is shared by both platforms, including date arithmetic such as `model.dateOfBirth + 18y <= model.hireDate`.
- First-class **Angular** (standalone providers, signals, reactive, template-driven and Signal Forms) and **React** (hooks) integrations, both optional peer dependencies.
- **Any data layer.** A ready-made **Breeze 3** integration ships with the package (an entity store, a model type resolver, a rule source and a validator), also an optional peer dependency. Any other persistence layer plugs into the same public extension points.
- A **[metadata editor](#metadata-editor)**, a desktop app for writing the rules through forms, with the library's own checks.

| Package | Folder | Install |
|---|---|---|
| `ideablade-validation` (npm) | [`js/`](js) | `npm i ideablade-validation rxjs` |
| `IdeaBlade.Validation` (NuGet) | [`dotnet/`](dotnet) | `dotnet add package IdeaBlade.Validation` |

## Quick start (TypeScript)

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

## Quick start (.NET)

```csharp
builder.Services.AddIdeaBladeValidation(options => options
    .AddMetadataFile("validation.metadata.json"));

// in a controller or service
var errors = validationService.ValidateModel(customer);
```

## Documentation

The [documentation site](https://breeze.github.io/ideablade-validation/) has these guides, searchable, and the API reference for both packages.

| Topic | |
|---|---|
| [Concepts](docs/concepts.md) | Architecture, context, groups, sync/async, and why RxJS |
| [Metadata reference](docs/metadata.md) | The JSON format ([schema](spec/validation-metadata.schema.json)) |
| [Validators](docs/validators.md) | Built-in validators, and writing your own |
| [Expressions](docs/expressions.md) | The safe expression language |
| [Security](docs/security.md) | Why expressions run in a safe interpreter instead of `eval` |
| [Angular](docs/angular.md) · [React](docs/react.md) · [.NET](docs/dotnet.md) | Integrations |
| [Integrating your data layer](docs/concepts.md#integrating-your-data-layer) · [Breeze](docs/breeze.md) | Connecting any persistence layer, and the ready-made Breeze integration |
| [Metadata editor](https://github.com/Breeze/ideablade-validation-editor) | A desktop app for editing the metadata ([below](#metadata-editor)) |
| API reference: [TypeScript](https://breeze.github.io/ideablade-validation/api/js/ideablade-validation/) · [.NET](https://breeze.github.io/ideablade-validation/api/dotnet/) | Every public type and member of the two packages |
| [AI assistants](#ai-assistants) | These docs and code for Claude Code and other MCP clients, through [IdeaBlade docs](https://github.com/Breeze/ideablade-docs) |

## Metadata editor

[IdeaBlade Validation Editor](https://github.com/Breeze/ideablade-validation-editor) is a desktop app (Electron and Angular) for writing the metadata through forms instead of by hand. It opens metadata in JSON files, in TypeScript (a `ModelValidationMetadataMap`) and in C# (a JSON string for `AddMetadataJson`), several side by side, and saves each in its own format. As you edit, it checks the rules with the schema and with this library itself, and it offers model types, properties, your application's own validators and expression functions from Breeze metadata and TypeScript and C# files, in the forms and in code completion for expressions. It also prints the rules in plain English, or exports them as HTML or PDF, for people who don't read JSON or code. See [Editing metadata in the editor](docs/metadata.md#editing-metadata-in-the-editor). Installers for Windows, macOS and Linux are in its [latest release](https://github.com/Breeze/ideablade-validation-editor/releases/latest).

## Example app: TempHire

[TempHire](https://github.com/Breeze/temphire.angular) is a staffing app that uses this framework end to end, in an [Angular](https://github.com/Breeze/temphire.angular) and a [React](https://github.com/Breeze/temphire.react) version that share one .NET server, [temphire.server](https://github.com/Breeze/temphire.server). Its rules are a JSON metadata file plus the server model's data annotations. The client installs them into Breeze, validates each unit of work continuously and shows the errors in its forms; the server checks every save against the database as it will be after the save. The documentation links to the code that does each part, marked **In TempHire**. Each client's README explains its validation in a section of its own, and the server's README explains how the server checks a save.

## AI assistants

This library is newer than what AI models were trained on, so an assistant asked to use it has nothing to remember and guesses at the API. [IdeaBlade docs](https://github.com/Breeze/ideablade-docs), an MCP server from the same team, gives assistants such as Claude Code this repository's documentation and code instead, along with Breeze 3 and TempHire, which show the library in a real application. A search returns a few short passages, each with its source and a link, so the assistant reads what it needs rather than whole pages or files. You run the server yourself, in one Docker container, and a Claude Code plugin adds the skill that tells Claude to look things up before writing code with the library. The Breeze 3 docs [set it up in three steps](https://breeze.github.io/breeze-client-v3/guide/ai-assistants#set-it-up-with-claude-code).

## Repository layout

```
js/        npm package: src/{core,validators,expressions,angular,react,breeze}, test/
dotnet/    NuGet package: src/IdeaBlade.Validation, test/IdeaBlade.Validation.Tests
spec/      shared JSON schema + expression conformance suite (run by both test suites)
docs/      documentation, published at https://breeze.github.io/ideablade-validation/ (see DOCS.md)
```

## Development

```powershell
cd js; npm install; npm test; npm run build
cd dotnet; dotnet test; dotnet pack -c Release -o artifacts
```

Node.js ≥ 22 (the package is ESM-only) and the .NET 10 SDK are required. `.node-version` pins the Node.js version for working on the repository, the current 26 LTS, which version managers such as nvs (`nvs auto`) and fnm pick up; CI tests on Node.js 22, 24 and 26.
