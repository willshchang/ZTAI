// @ts-check
// Flat config from the typescript-eslint quickstart:
// https://typescript-eslint.io/getting-started/
// Not type-aware yet.

import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // The hook scripts and their tests are plain JavaScript run by Node, so
    // `process` and `URL` are real globals there. TypeScript files don't need
    // this: tsc checks their names.
    // https://eslint.org/docs/latest/use/configure/language-options#predefined-global-variables
    files: ['**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
);
