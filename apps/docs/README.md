<picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/onacea-logo-dark.svg" />
    <img src="../../assets/onacea-logo.svg" alt="Onacea" width="320" />
  </picture>

## Terminal examples

Write commands for npm in a `bash` block. The build shows them for npm, Yarn, and pnpm, in tabs:

````md
```bash
npm install -D typescript
npx tsc --noEmit
```
````

The build fails for an npm command that it cannot convert. Add a rule for it to `CONVERSIONS` in `package-managers/convert-npm-commands.js`.
