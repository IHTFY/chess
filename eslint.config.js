import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig(
  { ignores: ['playwright-report/**', 'test-results/**', '.local/**'] },
  js.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      eqeqeq: 'error',
      'no-nested-ternary': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  { files: ['site/app/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['site/engine/worker.js'], languageOptions: { globals: globals.worker } },
  { files: ['*.config.js', 'tests/**/*.js', 'tools/**/*.js'], languageOptions: { globals: globals.node } },
  { files: ['tests/browser/**/*.js'], languageOptions: { globals: globals.browser } },
  // Kept as it was, so the comparison with it stays fair.
  { files: ['tools/old-engine.js'], rules: { 'no-useless-assignment': 'off', 'prefer-const': 'off' } },
);
