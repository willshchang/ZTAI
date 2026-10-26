// @ts-check
// Flat config from the typescript-eslint quickstart:
// https://typescript-eslint.io/getting-started/
// Not type-aware yet.

import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // The mutation sweep works in a copy of the engine under .sweep/ and
  // deletes it when it ends (engine/sweep/sweep.ts). A leftover copy is not
  // source.
  { ignores: [".sweep/**"] },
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
  {
    // Only the registry's wiring may import a type policy file, so there is
    // no way to a type policy around the base rules (proposal B5). The scan
    // in engine/test/unit/policy/type-imports.test.ts is the second net.
    // https://eslint.org/docs/latest/rules/no-restricted-imports
    files: ['**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)(access|agent-permission)(\\.[cm]?[jt]s)?$',
              message: 'Only engine/src/policy/request-types.ts imports a type policy file.',
            },
          ],
        },
      ],
      // The same for a dynamic import, which the rule above does not see.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'ImportExpression[source.value=/(^|\\/)(access|agent-permission)(\\.[cm]?[jt]s)?$/]',
          message: 'Only engine/src/policy/request-types.ts imports a type policy file.',
        },
      ],
    },
  },
  {
    files: ['engine/src/policy/request-types.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    // Policy is a pure function: no clock, no random numbers, no network,
    // no timers, no code built from text (ADR 0003, threat model E8). These
    // rules look at how a name is used, so a word in a comment or in a
    // message for a person is fine, and an alias such as `const p = process`
    // is still caught. The text scan in
    // engine/test/unit/policy/purity.test.ts stays as a second net.
    // https://eslint.org/docs/latest/rules/no-restricted-globals
    files: [
      'engine/src/policy/**/*.ts',
      'engine/src/directory/**/*.ts',
      // The two files outside the two folders that policy or the directory
      // imports a value from.
      'engine/src/canonical/canonical.ts',
      'engine/src/name-rules/name-rules.ts',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'process',
          'globalThis',
          'global',
          'Date',
          'fetch',
          'performance',
          'crypto',
          'setTimeout',
          'setInterval',
          'setImmediate',
          'queueMicrotask',
          'require',
          'XMLHttpRequest',
          'WebSocket',
          // Output is a side effect, Intl can read the clock and the
          // locale, and a Promise is asynchronous work without the
          // keywords.
          'console',
          'Intl',
          'Promise',
          // Two more clocks: Temporal.Now, and AbortSignal.timeout.
          'Temporal',
          'AbortSignal',
        ].map((name) => ({ name, message: 'Policy must stay pure (ADR 0003).' })),
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Policy must stay pure (ADR 0003).' },
      ],
      'no-restricted-syntax': [
        'error',
        { selector: 'ImportExpression', message: 'No dynamic import in policy (ADR 0003).' },
        { selector: 'AwaitExpression', message: 'Policy is synchronous (ADR 0003).' },
        { selector: ':function[async=true]', message: 'Policy is synchronous (ADR 0003).' },
        // (() => 0).constructor('return this')() builds code from text
        // without the word Function. A class's own constructor(...) is a
        // different node and is not matched.
        {
          selector: "MemberExpression[computed=false][property.name='constructor']",
          message: 'No .constructor in policy: it reaches the Function constructor (ADR 0003).',
        },
        {
          selector: "MemberExpression[computed=true][property.value='constructor']",
          message: 'No ["constructor"] in policy: it reaches the Function constructor (ADR 0003).',
        },
        // import.meta is where a module learns its own path and more.
        {
          selector: "MetaProperty[meta.name='import']",
          message: 'No import.meta in policy (ADR 0003).',
        },
      ],
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
);
