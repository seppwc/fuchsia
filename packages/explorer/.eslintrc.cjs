/** @type {import("eslint").Linter.Config} */
module.exports = {
  root: true,
  extends: ["@onacea/eslint-config/library.js"],
  parser: "@typescript-eslint/parser",
  parserOptions: {
    project: true,
  },
};
