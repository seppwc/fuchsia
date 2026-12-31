import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const PACKAGE_DIR = resolve(__dirname, "..");
const NAMES = "{ aggregate, command, t }";

/** The action creates its result in one entry point, and the executor recognizes it in the other. */
const CLOSE_A_CLOSED_TICKET = `
  const Ticket = aggregate("Ticket", {
    state: t.object({ id: t.string() }),
    errors: { alreadyClosed: t.void() },
    actions: { close: ({ fail }) => fail.alreadyClosed() },
  });
  const close = command({
    access: "public",
    schema: { input: t.object({}), output: t.object({}), errors: Ticket.errors.pick("alreadyClosed") },
    uses: {},
    run: async () => Ticket.rehydrate({ id: "tkt_1" }, 1).close(),
    examples: [{ name: "fails", input: {}, expect: { error: "alreadyClosed" } }],
  });
  new OperationExecutor({ operations: { "tickets.close": close }, adapters: [] })
    .execute({ name: "tickets.close", input: {}, actor: null })
    .then((outcome) => console.log(JSON.stringify(outcome)));
`;

describe("the built entry points", () => {
  it.each([
    [
      "module",
      `import ${NAMES} from "fuchsiajs"; import { OperationExecutor } from "fuchsiajs/runtime";`,
    ],
    [
      "commonjs",
      `const ${NAMES} = require("fuchsiajs"); const { OperationExecutor } = require("fuchsiajs/runtime");`,
    ],
  ])("accept each other's results as %s", (format, imports) => {
    const output = execFileSync(
      process.execPath,
      [`--input-type=${format}`, "--eval", imports + CLOSE_A_CLOSED_TICKET],
      { cwd: PACKAGE_DIR, encoding: "utf8" },
    );

    expect(JSON.parse(output)).toEqual({ ok: false, error: "alreadyClosed" });
  });
});
