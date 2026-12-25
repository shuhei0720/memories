import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/", ".wrangler/", "node_modules/", "worker-configuration.d.ts", "playwright-report/", "test-results/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // docs/rules/logging.md: 業務コードで console を直接使わない
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/worker/lib/logging/**"],
    rules: { "no-console": "error" },
  },
  {
    // docs/rules/architecture.md: web と worker は互いを import しない。共有は src/shared に置く
    files: ["src/web/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": ["error", { patterns: [{ group: ["**/worker/**"], message: "web から worker を import しない（src/shared を使う）" }] }],
    },
  },
  {
    files: ["src/worker/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["**/web/**"], message: "worker から web を import しない（src/shared を使う）" }] }],
    },
  },
  {
    // docs/rules/storage.md: 機能は、入口が決めた保存先（currentSpace）だけを使う。素のバケットに触れてよいのは spaces だけ
    files: ["src/worker/features/**/*.ts"],
    ignores: ["src/worker/features/spaces/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name='BUCKET']",
          message: "機能から素のバケットを使わない（currentSpace(c) の保存先を使う。docs/rules/storage.md）",
        },
      ],
    },
  },
  {
    // docs/rules/security.md: 利用者が入力した文字列を HTML として差し込まない
    files: ["src/web/**/*.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "dangerouslySetInnerHTML を使わない（docs/rules/security.md）",
        },
      ],
    },
  },
  {
    // src/shared は I/O を持たない純粋なコードだけを置く
    files: ["src/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["**/worker/**", "**/web/**"], message: "shared から worker / web を import しない" }] }],
    },
  },
  {
    files: ["*.config.{js,ts}", "tests/e2e/**/*.ts", "tests/support/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
);
