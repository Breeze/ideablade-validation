# IdeaBlade.Validation

A **cross-platform rules engine for validation**, in .NET and TypeScript. Define the rules once, in portable
JSON metadata, and validate live data with them on the server and on the client.

This is the .NET package. Its client-side counterpart is the
[`ideablade-validation`](https://www.npmjs.com/package/ideablade-validation) npm package, with Angular, React and
Breeze integrations. Both run the same JSON metadata, the same validator names and the same safe expression
language, so client and server validate identically, and the rules are written once instead of once per tier.
As with any 0.x version, the API may still change between minor versions.

```csharp
services.AddIdeaBladeValidation(v => v
    .AddMetadataFile("validation.metadata.json")
    .AddValidators(ValidatorFactory.Sync("isSku", (value, ctx) => value is string s && s.StartsWith("SKU")))
    .AddContextProvider<CurrentUserContextProvider>());

// in a scoped service / controller
var errors = await validationService.ValidateModelAsync(order);
if (errors.HasErrors()) { /* errors[i].ErrorMessage, .PropertyNames, .Id */ }
```

- Targets `netstandard2.0`, `net8.0` and `net10.0`.
- Works with any persistence layer: POCOs, DTOs, EF entities, a save bundle. It doesn't depend on Breeze or any ORM. Implement `IValidationEntityStore` to validate a set of entities from your own source, such as an EF change tracker, and `IValidationRuleSource` to supply rules your data layer already knows.
- `DataAnnotationsValidator` runs a model's data annotations. It works on any CLR object; registered as `breeze`, it pairs with the client's `breeze` validator.
- Conditions and `expression` validators run in a sandboxed interpreter. It has no JavaScript engine and no `eval`, and it has a step budget and a regex timeout. Dates take durations: `model.dateOfBirth + 18y <= model.hireDate`.
- Bring your own engine by implementing `IExpressionEvaluator`.

Full documentation: [the .NET guide](https://breeze.github.io/ideablade-validation/dotnet) and the
[API reference](https://breeze.github.io/ideablade-validation/api/dotnet/). Why rules belong with the data rather than in forms, and how the
library compares with schema libraries such as Zod: [the repository README](https://github.com/Breeze/ideablade-validation#why-this-framework).

The rules can be written through forms in [IdeaBlade Validation Editor](https://github.com/Breeze/ideablade-validation-editor),
a desktop app that opens metadata in JSON, TypeScript and C# files. [TempHire](https://github.com/Breeze/temphire.server)
is an example app whose .NET server checks every save against the database as it will be after the save.
