// The ESLint base of every package of applied: TypeScript strict and type-checked, the
// coding rules every package follows, and Prettier's switch-off of the style rules (to put
// last). Each package adds its own layer on top (apps/web, apps/e2e).
import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier/flat';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

/**
 * base
 *
 * Args:    tsconfigRootDir: the package's folder (import.meta.dirname of its config), where its
 *          tsconfig.json is found for the type-checked rules
 * Returns: the base config, to spread first in the package's defineConfig
 * Purpose: one set of rules for every package
 */
export function base(tsconfigRootDir) {
  return defineConfig([
    // What tools write: builds and coverage
    globalIgnores(['dist', 'coverage']),
    js.configs.recommended,
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,
    {
      linterOptions: {
        reportUnusedDisableDirectives: 'error',
        reportUnusedInlineConfigs: 'error',
      },
      rules: {
        curly: ['error', 'all'],
        eqeqeq: ['error', 'always'],
        'no-console': 'error',
        'no-implicit-coercion': 'error',
        'no-param-reassign': 'error',
        'object-shorthand': ['error', 'always'],
        'prefer-template': 'error',
        '@typescript-eslint/explicit-module-boundary-types': 'error',
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
        '@typescript-eslint/no-import-type-side-effects': 'error',
      },
    },
    {
      files: ['**/*.{ts,tsx,mts,cts}'],
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir } },
    },
    {
      // JS config files: outside tsconfig, so no typed rules
      files: ['**/*.{js,mjs,cjs}'],
      extends: [tseslint.configs.disableTypeChecked],
    },
  ]);
}

// Turns off the style rules Prettier handles: always the last entry of a package's config
export const prettier = prettierConfig;
