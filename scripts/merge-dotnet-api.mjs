// @ts-check
/**
 * Copies the .NET API reference (docs/_site/, built by DocFX) into the VitePress build, at api/dotnet/. DocFX's links
 * are all relative, so it works from there.
 *
 * DocFX also links the parts of a namespace's name separately, and so the `IdeaBlade` in IdeaBlade.Validation to a page
 * that doesn't exist: no type is in that namespace. Those links become plain text here.
 *
 * Run by `npm run docs:build`, after `vitepress build`.
 */
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const docsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const source = join(docsDir, '_site');
const target = join(docsDir, '.vitepress', 'dist', 'api', 'dotnet');

if (!existsSync(join(source, 'index.html'))) {
  console.error('merge-dotnet-api: docs/_site has no index.html. Run `npm run docs:api:dotnet` first.');
  process.exit(1);
}
if (existsSync(target)) {
  console.error('merge-dotnet-api: VitePress already wrote api/dotnet/, which belongs to DocFX.');
  process.exit(1);
}
cpSync(source, target, { recursive: true });

const reference = join(target, 'reference');
for (const name of readdirSync(reference).filter((file) => file.endsWith('.html'))) {
  const file = join(reference, name);
  const html = readFileSync(file, 'utf8');
  writeFileSync(file, html.replace(/<a [^>]*href="IdeaBlade\.html"[^>]*>([^<]*)<\/a>/g, '$1'));
}
console.log('merge-dotnet-api: copied the .NET API reference to api/dotnet/.');
