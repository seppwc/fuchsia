import { toCamelCase, type ScaffoldFile } from "./scaffold-templates";

/** A rule that throws until someone writes down its reason, and a test. Paths start at the project. */
export function renderRule(team: string, name: string): readonly ScaffoldFile[] {
  const constantName = toCamelCase(name);
  return [
    {
      path: `rules/${name}/${name}.rule.ts`,
      content: `import { rule } from "fuchsiajs/rules";

export const ${constantName} = rule("${team}/${name}", {
  // Why does your team want this? "fuchsia check" fails until you say so.
  why: "",
  check({ findImports, report }) {
    for (const { node } of findImports("some-package")) {
      report(node, {
        message: "Say what is wrong.",
        fix: "Say what to do instead.",
      });
    }
  },
});
`,
    },
    {
      path: `rules/${name}/${name}.test.ts`,
      content: `import assert from "node:assert/strict";
import { test } from "node:test";
import { testRule } from "fuchsiajs/rules";
import { ${constantName} } from "./${name}.rule.ts";

const FILE = "src/contexts/ordering/adapters/orders.adapter.ts";

test("reports the package", () => {
  const problems = testRule(${constantName}, { [FILE]: 'import "some-package";' });

  assert.deepEqual(problems.map(({ line }) => line), [1]);
});

test("accepts other packages", () => {
  const problems = testRule(${constantName}, { [FILE]: 'import "other-package";' });

  assert.deepEqual(problems, []);
});
`,
    },
  ];
}
