// Claude Code's PostToolUse hook on Edit and Write (.claude/settings.json): the file just written
// formatted by Prettier, as `pnpm format` would, so `pnpm check` never stops on formatting. Reads
// the hook's JSON on stdin; leaves alone a file outside the repository, one .prettierignore names,
// or one Prettier has no parser for. Never fails the edit: a file Prettier cannot parse is left
// as it is (typecheck and lint will say why).
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as prettier from 'prettier';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

let input = '';

for await (const chunk of process.stdin) {
  input += chunk;
}

const hook = JSON.parse(input || '{}');
const path = hook.tool_response?.filePath ?? hook.tool_input?.file_path;

if (typeof path !== 'string') {
  process.exit(0);
}

const file = resolve(path);
const inRepository = relative(ROOT, file);

if (inRepository.startsWith('..') || resolve(ROOT, inRepository) !== file) {
  process.exit(0);
}

try {
  const info = await prettier.getFileInfo(file, {
    ignorePath: resolve(ROOT, '.prettierignore'),
    resolveConfig: true,
  });

  if (info.ignored || info.inferredParser === null) {
    process.exit(0);
  }

  const options = (await prettier.resolveConfig(file)) ?? {};
  const source = readFileSync(file, 'utf8');
  const formatted = await prettier.format(source, { ...options, filepath: file });

  if (formatted !== source) {
    writeFileSync(file, formatted);
  }
} catch {
  // A syntax error: left to the compiler and the linter
}
