# `@fuchsiajs/typescript-plugin`

Shows the problems that `fuchsia check` finds in your editor, while you type.

```bash
npm install --save-dev @fuchsiajs/typescript-plugin
```

```json
{
  "compilerOptions": {
    "plugins": [{ "name": "@fuchsiajs/typescript-plugin" }]
  }
}
```

Then let the editor use the TypeScript version of your project. In VS Code, run **TypeScript: Select TypeScript Version**, and choose **Use Workspace Version**.

- **It needs `tsserver` of TypeScript 5.9 or 6,** in the same minor version that `@fuchsiajs/compiler` uses. It does not work with the native TypeScript 7.
- **It does not replace `fuchsia check`.** It does not run the rules of your team or the examples, and `tsc` ignores it.

See [Editor](../../apps/docs/pages/docs/tools/editor.mdx).
