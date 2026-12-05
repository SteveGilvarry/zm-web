import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // .claude holds agent worktrees: full checkouts that lint on their own.
  globalIgnores(['dist', 'coverage', 'test-results', 'playwright-report', '.claude']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  {
    // Playwright specs and config are Node, not React. The fixture API names
    // its injector `use`, which the React-Compiler hooks rules read as a hook
    // call in a non-component function; and fast-refresh has no meaning here.
    files: ['e2e/**/*.{ts,tsx}', 'playwright.config.ts', 'vite.config.ts', 'vitest.config.ts', 'i18next.config.ts', 'scripts/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    // A skip with no condition or no reason hides a test on every engine
    // and leaves no record of why.
    files: ['e2e/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', {
        selector: "CallExpression[callee.object.name='test'][callee.property.name=/^(skip|fixme)$/][arguments.length<2]",
        message: 'Give test.skip a condition and a reason that names the engine bug or the product decision.',
      }],
    },
  },
])
