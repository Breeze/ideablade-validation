// @ts-check
/**
 * Generates the TypeScript API reference as markdown into the VitePress site, so that the guides and this reference
 * share one navigation and one search index. Run by `npm run docs:api:js`.
 *
 * Each entry point is an import path of the npm package, and its `@module` comment names that path. A new entry in the
 * `exports` of js/package.json needs a line here.
 */

/** @type {Partial<import('typedoc').TypeDocOptions>} */
export default {
  entryPoints: [
    'js/src/index.ts',
    'js/src/angular/index.ts',
    'js/src/angular/signal-forms.ts',
    'js/src/react/index.tsx',
    'js/src/breeze/index.ts',
  ],
  tsconfig: 'js/tsconfig.json',
  plugin: ['typedoc-plugin-markdown', 'typedoc-vitepress-theme', './scripts/typedoc-require-docs.mjs'],
  out: 'docs/api/js',
  // Sidebar links are computed relative to this: /api/js/..., which is what the site serves.
  docsRoot: './docs',
  excludePrivate: true,
  excludeInternal: true,
  excludeExternals: true,
  readme: 'none',
  githubPages: false,
  // List the import paths side by side, not the longer ones inside the shorter.
  navigation: { includeGroups: true, includeFolders: false },
  sort: ['kind', 'alphabetical'],
  intentionallyNotExported: ['Ctx'],
  treatWarningsAsErrors: true,
  // TypeDoc runs on TypeScript 6, the library is written for 7, and 6 rejects a cast that 7 accepts. Type errors are
  // `npm run typecheck`'s job, in js/.
  skipErrorChecking: true,
};
