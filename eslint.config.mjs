// Lint for real problems only (bugs, hooks misuse, dead code). Formatting is
// not enforced here, so lint never fights over style.
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/storybook-static/**',
      '**/coverage/**',
      'apps/mobile/android/**',
      'apps/mobile/.expo/**',
      'apps/web/.astro/**',
      '**/*.cjs',
      '**/*.astro',
      'apps/mobile/metro.config.js',
      'apps/mobile/jest.config.js',
      // Toolbox portal (YAML fixtures/tests) and vendored shell action — not JS.
      '.toolbox/**',
      '.github/actions/toolbox-report/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-constant-condition': ['error', { checkLoops: false }],
    },
  },
  {
    // Type-aware: an un-awaited Promise (e.g. expo-file-system's async move)
    // caused a real data-loss bug on Android, so this is an error.
    files: ['packages/core/src/**/*.ts', 'apps/cli/src/**/*.ts', 'apps/mobile/src/**/*.{ts,tsx}'],
    ignores: ['**/*.stories.tsx'],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['**/test/**', '**/*.test.*', '**/storybook-tests/**', 'apps/mobile/test/**'],
    languageOptions: { globals: { ...globals.jest } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
