/** In the order of the tabs. The first one is the default. */
const PACKAGE_MANAGERS = ["npm", "yarn", "pnpm"];

/** Remembers the reader's choice across pages. */
const PACKAGE_MANAGER_STORAGE_KEY = "package-manager";

const NPM_COMMAND = /^(npm|npx) /;
const COMMAND_SEPARATOR = " && ";

/** The first matching rule applies. `$1` is the rest of the command. */
const CONVERSIONS = [
  { npm: /^npm install$/, yarn: "yarn install", pnpm: "pnpm install" },
  {
    npm: /^npm install -g (.+)$/,
    yarn: "yarn global add $1",
    pnpm: "pnpm add -g $1",
  },
  { npm: /^npm install (.+)$/, yarn: "yarn add $1", pnpm: "pnpm add $1" },
  { npm: /^npm init -y$/, yarn: "yarn init -y", pnpm: "pnpm init" },
  // Yarn has no command for this, and npm comes with Node.js.
  { npm: /^npm pkg (.+)$/, yarn: "npm pkg $1", pnpm: "pnpm pkg $1" },
  // A scoped name is a package to download. Any other name is an installed binary.
  { npm: /^npx (@.+)$/, yarn: "yarn dlx $1", pnpm: "pnpm dlx $1" },
  { npm: /^npx ([^-].*)$/, yarn: "yarn $1", pnpm: "pnpm exec $1" },
];

function convertCommand(command, packageManager) {
  if (!NPM_COMMAND.test(command)) return command;

  const conversion = CONVERSIONS.find(({ npm }) => npm.test(command));
  if (!conversion) {
    throw new Error(
      `Cannot convert "${command}" to ${packageManager}. Add it to CONVERSIONS.`,
    );
  }
  return command.replace(conversion.npm, conversion[packageManager]);
}

/** Whether a line of the script runs npm or npx. */
function hasNpmCommands(script) {
  return script.split("\n").some((line) => NPM_COMMAND.test(line));
}

/**
 * Rewrites the npm and npx commands of a shell script for another package
 * manager. Other commands and comments stay as they are.
 */
function convertNpmCommands(script, packageManager) {
  if (packageManager === "npm") return script;

  return script
    .split("\n")
    .map((line) =>
      line
        .split(COMMAND_SEPARATOR)
        .map((command) => convertCommand(command, packageManager))
        .join(COMMAND_SEPARATOR),
    )
    .join("\n");
}

module.exports = {
  PACKAGE_MANAGERS,
  PACKAGE_MANAGER_STORAGE_KEY,
  convertNpmCommands,
  hasNpmCommands,
};
