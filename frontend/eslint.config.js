import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import jsxA11y from "eslint-plugin-jsx-a11y";
import tseslint from "typescript-eslint";

// Mirrors the backend's simplicity gates (backend/README.md): small functions, small files.
export default defineConfig(
  {
    ignores: [
      "build/",
      ".react-router/",
      "app/lib/api-types.d.ts",
      "test-results/",
      "playwright-report/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  jsxA11y.flatConfigs.strict,
  {
    rules: {
      complexity: ["error", 5],
      "max-params": ["error", 4],
      "max-depth": ["error", 2],
      "max-statements": ["error", 25],
      "max-lines": ["error", { max: 250 }],
      // React Router loaders end with a thrown Response (redirect, 404); nothing else may be thrown.
      "@typescript-eslint/only-throw-error": ["error", { allow: [{ from: "lib", name: "Response" }] }],
    },
  },
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
  // node:test registers tests through promises it awaits itself.
  { files: ["**/*.test.ts"], rules: { "@typescript-eslint/no-floating-promises": "off" } },
);
