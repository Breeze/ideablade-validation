# The documentation site

https://breeze.github.io/ideablade-validation/ has three parts:

| Part | Source | Built by |
|---|---|---|
| Guides | `docs/*.md`, also read on GitHub | [VitePress](https://vitepress.dev) |
| TypeScript API reference, `/api/js/` | doc comments in `js/src` | [TypeDoc](https://typedoc.org), as pages of the VitePress site |
| .NET API reference, `/api/dotnet/` | doc comments in `dotnet/src` | [DocFX](https://dotnet.github.io/docfx/), copied into the built site |

The tools are in the `package.json` at the repository root and in `.config/dotnet-tools.json`. They are separate from the npm package in `js/`, because TypeDoc doesn't support the TypeScript version used there yet.

## Building and viewing

Needs Node.js 22 or later and the .NET 10 SDK.

```
npm ci                 # once
npm ci --prefix js     # once: the types that the library's source imports
npm run docs:dev       # the guides and the TypeScript reference, with hot reload
npm run docs:build     # the whole site, with all checks
npm run docs:preview   # serves the last docs:build
```

`docs:dev` doesn't include the .NET reference, and picks up a changed doc comment only after a restart.

CI runs `docs:build` on every pull request. It fails on a link to a missing page or heading, and on any TypeDoc or DocFX warning, such as a `{@link}` or `cref` that doesn't resolve.

## Publishing

Nothing is published automatically. Run the **Publish docs** workflow on `main` (Actions tab, or `gh workflow run docs.yml`):

- after a release, once both packages are on npm and NuGet;
- after a change to the docs, provided `main` has no API changes that aren't released yet.

The site describes the latest release only. Older versions of the guides are in the repository, under each release's tag.

## Writing

- Every public item needs a doc comment. The docs build fails on a TypeScript export or member without one, and the C# compiler on a public .NET member.
- The guides must work on GitHub too. Link between them with relative `.md` paths, and to anything outside `docs/` or in the API reference with a full URL. Headings get the same anchors as on GitHub.
- A new guide needs an entry in the sidebar in `docs/.vitepress/config.mts`.
- A new import path of the npm package needs an entry point in `typedoc.config.mjs`, a `@module` comment in its source file, and a row in `docs/api/index.md`.
