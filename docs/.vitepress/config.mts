import { slug } from 'github-slugger';
import { defineConfig } from 'vitepress';
import typedocSidebar from '../api/js/typedoc-sidebar.json';

// The .NET API reference is built by DocFX and merged into the built site (scripts/merge-dotnet-api.mjs), so it isn't
// a VitePress page. target: '_self' makes a link to it a plain page load; the router would answer with a 404.
const dotnetApi = { link: '/api/dotnet/index.html', target: '_self' } as const;

const guideSidebar = [
  {
    text: 'Introduction',
    items: [
      { text: 'Overview', link: '/' },
      { text: 'Concepts', link: '/concepts' },
      { text: 'AI assistants', link: '/ai-assistants' },
    ],
  },
  {
    text: 'Writing rules',
    items: [
      { text: 'Metadata reference', link: '/metadata' },
      { text: 'Validators', link: '/validators' },
      { text: 'Expression language', link: '/expressions' },
      { text: 'Security', link: '/security' },
    ],
  },
  {
    text: 'Integrations',
    items: [
      { text: 'Angular', link: '/angular' },
      { text: 'React', link: '/react' },
      { text: 'Breeze', link: '/breeze' },
      { text: '.NET', link: '/dotnet' },
    ],
  },
  {
    text: 'API reference',
    items: [
      { text: 'Overview', link: '/api/' },
      { text: 'TypeScript', link: '/api/js/ideablade-validation/' },
      { text: '.NET', ...dotnetApi },
    ],
  },
];

const apiSidebar = [
  {
    text: 'API reference',
    items: [
      { text: 'Overview', link: '/api/' },
      { text: '.NET', ...dotnetApi },
    ],
  },
  {
    text: 'TypeScript',
    // `angular` rather than `ideablade-validation/angular`, which wraps.
    items: typedocSidebar.map((module) => ({ ...module, text: module.text.replace('ideablade-validation/', '') })),
  },
];

export default defineConfig({
  title: 'IdeaBlade Validation',
  description: 'A cross-platform rules engine for validation, in TypeScript and .NET',
  lang: 'en-US',
  // GitHub Pages serves the site at /ideablade-validation/; .github/workflows/docs.yml sets DOCS_BASE to that.
  base: process.env.DOCS_BASE ?? '/',
  cleanUrls: true,
  lastUpdated: true,

  // DocFX's source and output.
  srcExclude: ['dotnet-api/**', '_site/**'],

  // No previous/next links in the API reference: its pages aren't read in order, and the router can't open the .NET ones.
  transformPageData(page) {
    if (page.relativePath.startsWith('api/')) {
      page.frontmatter.prev = false;
      page.frontmatter.next = false;
    }
    // Generated: there is no page to edit.
    if (page.relativePath.startsWith('api/js/')) page.frontmatter.editLink = false;
  },

  markdown: {
    // The guides are also read on GitHub, so headings get the anchors GitHub gives them. VitePress's own differ where
    // a heading has punctuation, and a link would then work in only one of the two places.
    anchor: { slugify: slug },
  },

  themeConfig: {
    search: { provider: 'local' },

    nav: [
      { text: 'Guide', link: '/concepts' },
      {
        text: 'API',
        items: [
          { text: 'TypeScript', link: '/api/js/ideablade-validation/' },
          { text: '.NET', ...dotnetApi },
        ],
      },
      { text: 'Release notes', link: 'https://github.com/Breeze/ideablade-validation/releases' },
      { text: 'Metadata editor', link: 'https://github.com/Breeze/ideablade-validation-editor' },
    ],

    sidebar: {
      '/api/': apiSidebar,
      '/': guideSidebar,
    },

    outline: [2, 3],

    socialLinks: [{ icon: 'github', link: 'https://github.com/Breeze/ideablade-validation' }],

    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © IdeaBlade',
    },

    editLink: {
      pattern: 'https://github.com/Breeze/ideablade-validation/edit/main/docs/:path',
      text: 'Edit this page on GitHub',
    },
  },
});
