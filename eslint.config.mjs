import js from "@eslint/js";
import tseslint from "typescript-eslint";

/**
 * Flat ESLint config.
 *
 * The import-boundary rules below enforce the dependency direction from
 * docs/02-architecture/lld.md: domain knows nothing, application knows ports,
 * adapters implement ports, app touches everything but stays thin.
 */
export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "coverage/**",
      "test-results/**",
      "playwright-report/**",
      "src/generated/**",
      "prisma/schema.d.ts",
      "migrations/**",
      "next-env.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      eqeqeq: ["error", "smart"],
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/adapters/*",
                "@/application/*",
                "@/app/*",
                "@/pipelines/*",
                "next",
                "next/*",
                "react",
                "react-dom",
                "better-auth",
                "better-auth/*",
                "ioredis",
                "pino",
                "prisma",
                "@prisma/*",
                "mongodb",
              ],
              message: "domain must stay framework-free (see docs/02-architecture/lld.md)",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/ports/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/adapters/*", "@/app/*", "next", "next/*", "react", "react-dom"],
              message: "ports may only depend on domain types",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/adapters/*",
                "@/app/*",
                "next",
                "next/*",
                "react",
                "react-dom",
                "@prisma/*",
              ],
              message: "application depends on ports, not on adapters or framework code",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["tests/**/*.ts", "scripts/**/*.ts", "**/*.config.ts", "**/*.config.mjs"],
    rules: {
      "no-console": "off",
    },
  },
);
