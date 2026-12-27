const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  convertNpmCommands,
  hasNpmCommands,
} = require("./convert-npm-commands");

describe("convertNpmCommands", () => {
  for (const [npm, yarn, pnpm] of [
    ["npm install", "yarn install", "pnpm install"],
    [
      "npm install -D vite@6 pg",
      "yarn add -D vite@6 pg",
      "pnpm add -D vite@6 pg",
    ],
    [
      "npm install -g @acme/cli",
      "yarn global add @acme/cli",
      "pnpm add -g @acme/cli",
    ],
    ["npm init -y", "yarn init -y", "pnpm init"],
    [
      "npm pkg set type=module",
      "npm pkg set type=module",
      "pnpm pkg set type=module",
    ],
    [
      "npx vite --port 3000",
      "yarn vite --port 3000",
      "pnpm exec vite --port 3000",
    ],
    [
      "npx @acme/cli new app",
      "yarn dlx @acme/cli new app",
      "pnpm dlx @acme/cli new app",
    ],
    [
      "npm install a && npm install -D b",
      "yarn add a && yarn add -D b",
      "pnpm add a && pnpm add -D b",
    ],
  ]) {
    it(`converts "${npm}"`, () => {
      assert.equal(convertNpmCommands(npm, "npm"), npm);
      assert.equal(convertNpmCommands(npm, "yarn"), yarn);
      assert.equal(convertNpmCommands(npm, "pnpm"), pnpm);
    });
  }

  it("keeps other commands, continued lines, and comments", () => {
    const script =
      "docker run redis:8\nnpx acme sync \\\n  --out api.ts\n# npm is not run here";

    const converted = convertNpmCommands(script, "pnpm");

    assert.equal(
      converted,
      "docker run redis:8\npnpm exec acme sync \\\n  --out api.ts\n# npm is not run here",
    );
  });

  it("rejects an npm command that it does not know", () => {
    assert.throws(
      () => convertNpmCommands("npm audit fix", "yarn"),
      /Cannot convert "npm audit fix"/,
    );
  });
});

describe("hasNpmCommands", () => {
  it("finds a command on any line", () => {
    assert.equal(hasNpmCommands("docker run redis:8\nnpm install redis"), true);
  });

  it("ignores scripts that only mention npm", () => {
    assert.equal(hasNpmCommands("pnpm install\n# npm install"), false);
  });
});
