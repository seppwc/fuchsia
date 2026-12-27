const {
  PACKAGE_MANAGERS,
  PACKAGE_MANAGER_STORAGE_KEY,
  convertNpmCommands,
  hasNpmCommands,
} = require("./convert-npm-commands");

const SHELL_LANGUAGE = "bash";
const TABS = "PackageManagerTabs";
const TAB = "PackageManagerTab";

/** `import { Tabs as PackageManagerTabs, Tab as PackageManagerTab } from "nextra/components"` */
const TABS_IMPORT = {
  type: "mdxjsEsm",
  data: {
    estree: {
      type: "Program",
      sourceType: "module",
      body: [
        {
          type: "ImportDeclaration",
          source: { type: "Literal", value: "nextra/components" },
          specifiers: [
            importSpecifier("Tabs", TABS),
            importSpecifier("Tab", TAB),
          ],
        },
      ],
    },
  },
};

function importSpecifier(imported, local) {
  return {
    type: "ImportSpecifier",
    imported: { type: "Identifier", name: imported },
    local: { type: "Identifier", name: local },
  };
}

function createTabs(codeBlock) {
  return {
    type: "mdxJsxFlowElement",
    name: TABS,
    attributes: [
      {
        type: "mdxJsxAttribute",
        name: "items",
        value: createItemsExpression(),
      },
      {
        type: "mdxJsxAttribute",
        name: "storageKey",
        value: PACKAGE_MANAGER_STORAGE_KEY,
      },
    ],
    children: PACKAGE_MANAGERS.map((packageManager) => ({
      type: "mdxJsxFlowElement",
      name: TAB,
      attributes: [],
      children: [
        {
          ...codeBlock,
          value: convertNpmCommands(codeBlock.value, packageManager),
        },
      ],
    })),
  };
}

function createItemsExpression() {
  const elements = PACKAGE_MANAGERS.map((value) => ({
    type: "Literal",
    value,
  }));
  const expression = { type: "ArrayExpression", elements };
  return {
    type: "mdxJsxAttributeValueExpression",
    data: {
      estree: {
        type: "Program",
        body: [{ type: "ExpressionStatement", expression }],
      },
    },
  };
}

function isNpmExample(node) {
  return (
    node.type === "code" &&
    node.lang === SHELL_LANGUAGE &&
    hasNpmCommands(node.value)
  );
}

function addTabs(parent) {
  let hasTabs = false;
  parent.children = parent.children.map((node) => {
    if (isNpmExample(node)) {
      hasTabs = true;
      return createTabs(node);
    }
    if (node.children && addTabs(node)) hasTabs = true;
    return node;
  });
  return hasTabs;
}

/** Shows every `bash` block that runs npm or npx once per package manager, in tabs. */
module.exports = function remarkPackageManagerTabs() {
  return (tree) => {
    if (addTabs(tree)) tree.children.unshift(TABS_IMPORT);
  };
};
