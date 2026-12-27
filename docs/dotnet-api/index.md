# .NET API reference

The public types of the NuGet package [IdeaBlade.Validation](https://www.nuget.org/packages/IdeaBlade.Validation), generated from the doc comments in its source.

| Namespace | What's in it | Start at |
|---|---|---|
| [Microsoft.Extensions.DependencyInjection](xref:Microsoft.Extensions.DependencyInjection) | Registering the library with `AddIdeaBladeValidation` | <xref:Microsoft.Extensions.DependencyInjection.ValidationServiceCollectionExtensions> |
| [IdeaBlade.Validation](xref:IdeaBlade.Validation) | Validating objects, errors, and writing validators | <xref:IdeaBlade.Validation.ValidationService>, <xref:IdeaBlade.Validation.ValidationError>, <xref:IdeaBlade.Validation.ValidatorFactory> |
| [IdeaBlade.Validation.Metadata](xref:IdeaBlade.Validation.Metadata) | The rules, as JSON metadata and as loaded | <xref:IdeaBlade.Validation.Metadata.ValidationMetadata> |
| [IdeaBlade.Validation.Validators](xref:IdeaBlade.Validation.Validators) | The built-in validators | <xref:IdeaBlade.Validation.Validators.DefaultValidators> |
| [IdeaBlade.Validation.Expressions](xref:IdeaBlade.Validation.Expressions) | The expression language: parser and evaluator | <xref:IdeaBlade.Validation.Expressions.SafeExpressionEvaluator> |

The reference is built from the `net10.0` target of the package, which also targets `net8.0` and `netstandard2.0`.

New to the library? The [guide to the .NET package](https://breeze.github.io/ideablade-validation/dotnet) is the place to start.
