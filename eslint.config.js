import { defineConfig, globalIgnores } from "eslint/config";
import security from "eslint-plugin-security";
import tseslint from "typescript-eslint";

export default defineConfig([
  // client/ has its own ESLint config, dist/ and coverage/ are build output,
  // and .github/ holds CI tooling rather than application code.
  globalIgnores(["dist", "coverage", "client", ".github"]),
  {
    files: ["**/*.ts"],
    extends: [tseslint.configs.recommended],
    rules: {
      // CLAUDE.md §3: `any` and @ts-ignore are disallowed.
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "error",
    },
  },
  {
    // Lab 10: static security rules (eval, unsafe regex, child_process, fs
    // paths, timing-unsafe comparison, ...) on application code. Tests are
    // excluded: they build fixtures and forged tokens on purpose.
    files: ["src/**/*.ts"],
    ignores: ["src/**/__tests__/**", "src/test/**"],
    extends: [security.configs.recommended],
  },
]);
