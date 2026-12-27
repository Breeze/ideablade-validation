// @ts-check
/**
 * Builds the .NET API reference with DocFX, into docs/_site/, and fails on any warning.
 *
 * DocFX calls a dead link or an unresolved cref a warning and exits 0, so without this a broken reference would build
 * and go live. Run by `npm run docs:api:dotnet`, and so by `docs:build`.
 */
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const docfxJson = join(repoRoot, 'docs', 'docfx.json');

/** Runs `dotnet <args>`, echoing its output, and returns that output without colour codes. */
function dotnet(/** @type {string[]} */ ...args) {
  const result = spawnSync('dotnet', args, { cwd: repoRoot, encoding: 'utf8' });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  process.stdout.write(output);
  if (result.status !== 0) {
    console.error(`build-dotnet-api: dotnet ${args.join(' ')} failed (exit ${result.status}).`);
    process.exit(1);
  }
  return output.replace(/\x1b\[[0-9;]*m/g, '');
}

/** Runs a DocFX step and stops on a warning: `warning: ...` or `file(line,col): warning Code: ...`. */
function docfx(/** @type {string} */ step) {
  const warnings = dotnet('docfx', step, docfxJson)
    .split(/\r?\n/)
    .filter((line) => /(^|\)): ?warning\b|^warning:/i.test(line.trim()));
  if (warnings.length) {
    console.error(`\nbuild-dotnet-api: docfx ${step} reported ${warnings.length} warning(s):`);
    for (const warning of warnings) console.error('  ' + warning.trim());
    process.exit(1);
  }
}

// Stale output would keep pages for types that no longer exist.
rmSync(join(repoRoot, 'docs', '_site'), { recursive: true, force: true });
rmSync(join(repoRoot, 'docs', 'dotnet-api', 'reference'), { recursive: true, force: true });

dotnet('tool', 'restore');
docfx('metadata');
docfx('build');
