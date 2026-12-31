// This configuration only applies to the package manager root.
/** @type {import("eslint").Linter.Config} */
module.exports = {
  root: true,
  extends: ["@onacea/eslint-config/library.js"],
  ignorePatterns: ["apps/**", "packages/**"],
};
