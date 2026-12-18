import js from "@eslint/js";
import prettier from "eslint-config-prettier/flat";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const reactHooksRecommended = reactHooks.configs.flat["recommended-latest"];

export default defineConfig([
  globalIgnores(["dist/", "coverage/", "docs/api/", "examples/"]),
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ["benchmark/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["src/react/**/*.ts", "test/react.test.ts"],
    plugins: reactHooksRecommended.plugins,
    rules: reactHooksRecommended.rules,
  },
  prettier,
]);
