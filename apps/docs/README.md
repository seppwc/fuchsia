<img src="../../assets/fuchsia-logo.svg" alt="FuchsiaJS" width="320" />

## Terminal examples

Write commands for npm in a `bash` block. The build shows them for npm, Yarn, and pnpm, in tabs:

````md
```bash
npm install -D typescript
npx tsc --noEmit
```
````

The build fails for an npm command that it cannot convert. Add a rule for it to `CONVERSIONS` in `package-managers/convert-npm-commands.js`.
