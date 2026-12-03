// eslint-plugin-jsx-a11y 6.10 ships no type declarations. This covers the part
// eslint.config.mjs uses, so that file typechecks.
declare module "eslint-plugin-jsx-a11y" {
  import type { ESLint, Linter } from "eslint";

  const plugin: ESLint.Plugin & {
    flatConfigs: { recommended: Linter.Config; strict: Linter.Config };
  };
  export default plugin;
}
