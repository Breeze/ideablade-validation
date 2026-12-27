---
layout: home

hero:
  name: IdeaBlade Validation
  text: One set of rules, on the client and the server
  tagline: A cross-platform rules engine for validation, in TypeScript and .NET. Define the rules once, in portable JSON metadata, and validate live data with them continuously.
  actions:
    - theme: brand
      text: Concepts
      link: /concepts
    - theme: alt
      text: Metadata reference
      link: /metadata
    - theme: alt
      text: API reference
      link: /api/

features:
  - title: Rules as data
    details: Rules per model type live in JSON metadata, with groups, conditions and inheritance. The browser and the server run the same file.
    link: /metadata
  - title: Continuous validation
    details: Data is validated whenever it changes, up to whole entity stores and rules across entities, whether or not a form shows it.
    link: /concepts
  - title: Safe expressions
    details: Conditions and rules in a small expression language, shared by both platforms. It uses no eval and works under a strict Content Security Policy.
    link: /expressions
  - title: Angular and React
    details: Providers, signals, hooks and forms integrations, which know when to show an error, so a new record isn't all red at once.
    link: /angular
  - title: Any data layer
    details: The core doesn't depend on one. A Breeze 3 integration is included, and others plug into the same extension points.
    link: /breeze
  - title: .NET
    details: The same metadata, validators and expressions on the server, through dependency injection, plus your model's data annotations.
    link: /dotnet
---

## Install

| Platform | Package | Command |
|---|---|---|
| TypeScript | [`ideablade-validation`](https://www.npmjs.com/package/ideablade-validation) | `npm i ideablade-validation rxjs` |
| .NET | [`IdeaBlade.Validation`](https://www.nuget.org/packages/IdeaBlade.Validation) | `dotnet add package IdeaBlade.Validation` |

## Quick start

::: code-group

```ts [TypeScript]
import { createValidationService } from 'ideablade-validation';

const service = createValidationService({
  metadata: {
    Customer: {
      properties: {
        name:  { displayName: 'Name', required: true, maxLength: 50 },
        email: { displayName: 'E-mail', rules: ['email'] },
      },
    },
  },
});

service.validateModelSync({ name: '', email: 'nope' }, 'Customer')
  .map((e) => e.errorMessage);
// ['Name is required', 'E-mail is not a valid email address']
```

```csharp [.NET]
builder.Services.AddIdeaBladeValidation(options => options
    .AddMetadataFile("validation.metadata.json"));

// in a controller or service
var errors = validationService.ValidateModel(customer);
```

:::

Next: [Concepts](concepts.md), or straight to [Angular](angular.md), [React](react.md), [Breeze](breeze.md) or [.NET](dotnet.md). If you work with an AI coding assistant, give it these docs first: see [AI assistants](ai-assistants.md).

To see it in a real application, look at TempHire, a staffing app with an [Angular](https://github.com/Breeze/temphire.angular) and a [React](https://github.com/Breeze/temphire.react) client that share one [.NET server](https://github.com/Breeze/temphire.server).
