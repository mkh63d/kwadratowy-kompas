import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

const RAW_BUILDERS = {
  wrapper: {
    generated: ["query", "mutation", "action"],
    generic: ["queryGeneric", "mutationGeneric", "actionGeneric"],
    message:
      "Public Convex functions use the wrappers from convex/lib/functions.ts (spec §5.3).",
  },
  http: {
    generated: ["httpAction"],
    generic: ["httpActionGeneric"],
    message:
      "HTTP actions live only in convex/http.ts and convex/*/httpHandler.ts (spec §5.3).",
  },
};

function restrictRawBuilders({ allow = [], allowGeneric = false } = {}) {
  const restricted = Object.entries(RAW_BUILDERS)
    .filter(([kind]) => !allow.includes(kind))
    .map(([, builders]) => builders);
  return [
    "error",
    {
      patterns: restricted.map(({ generated, message }) => ({
        group: ["**/_generated/server", "**/_generated/server.js"],
        importNames: generated,
        message,
      })),
      paths: allowGeneric
        ? []
        : restricted.map(({ generic, message }) => ({
            name: "convex/server",
            importNames: generic,
            message,
          })),
    },
  ];
}

// Vercel runs api/ as ES modules, where a relative import without the extension
// only fails once deployed; tsc's bundler resolution accepts it.
const EXTENSIONLESS_RELATIVE_IMPORTS = [
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
].map((node) => ({
  selector: `${node}[source.value=/^\\./]:not([source.value=/\\.js$/])`,
  message: "Relative imports in api/ need the .js extension.",
}));

// Function code from convex/ would be bundled into the Vercel function; the generated `api`
// holds only references. Slashes are \u002F because esquery regexes cannot contain "/".
const CONVEX_SOURCE =
  "^\\.{1,2}\\u002F(.*\\u002F)?convex\\u002F(?!_generated\\u002Fapi\\.js$)";
const CONVEX_SOURCE_MESSAGE =
  "From convex/, api/ may import only _generated/api.js as a value; use `import type` for the rest.";

// The import rule below does not see `import()`, and `export { type X }` still loads the module.
const CONVEX_SOURCE_SYNTAX = [
  `ImportExpression[source.value=/${CONVEX_SOURCE}/]`,
  `ExportNamedDeclaration[exportKind="value"][source.value=/${CONVEX_SOURCE}/]:not(:has(ExportSpecifier[exportKind="value"]))`,
].map((selector) => ({ selector, message: CONVEX_SOURCE_MESSAGE }));

export default tseslint.config(
  {
    ignores: [
      "dist",
      "dist-e2e",
      "coverage",
      "reports",
      "convex/_generated",
      "playwright-report",
      "test-results",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    extends: [reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["api/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...EXTENSIONLESS_RELATIVE_IMPORTS,
        ...CONVEX_SOURCE_SYNTAX,
      ],
      // A separate rule, so the raw-builder bans of `no-restricted-imports` stay as they are.
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: CONVEX_SOURCE,
              allowTypeImports: true,
              message: CONVEX_SOURCE_MESSAGE,
            },
          ],
        },
      ],
      // `import { type X }` keeps the import at runtime under verbatimModuleSyntax.
      "@typescript-eslint/no-import-type-side-effects": "error",
    },
  },
  {
    rules: { "no-restricted-imports": restrictRawBuilders() },
  },
  {
    files: ["convex/lib/functions.ts"],
    rules: {
      "no-restricted-imports": restrictRawBuilders({ allow: ["wrapper"] }),
    },
  },
  {
    files: ["convex/http.ts", "convex/*/httpHandler.ts"],
    rules: {
      "no-restricted-imports": restrictRawBuilders({ allow: ["http"] }),
    },
  },
  {
    files: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": restrictRawBuilders({ allowGeneric: true }),
    },
  },
  prettier,
);
