import { fileURLToPath } from "node:url";
import { loadPackagedContext, type LoadedContexts } from "../../node/context-loader";
import type { PackagedContext, PackagedDefinitions } from "./context-package";

function assertDistinct(packages: readonly PackagedContext[]): void {
  packages.forEach(({ name, contract }, index) => {
    const earlier = packages.slice(0, index);
    if (earlier.some((other) => other.name === name)) {
      throw new Error(`Two context packages have the name "${name}". Give one another name.`);
    }
    if (earlier.some((other) => other.contract === contract)) {
      throw new Error(
        `An app can use context package "${contract.name}" only once, because both would share its ports.`,
      );
    }
  });
}

function contextNamesOf({ contracts, ...definitions }: LoadedContexts): ReadonlySet<string> {
  const names = Object.values(definitions).flatMap((record) => Object.keys(record));
  // A page outside contexts has a name without a context.
  const contextNames = names.filter((name) => name.includes(".")).map((name) => name.split(".")[0]!);
  return new Set([...Object.keys(contracts), ...contextNames]);
}

/** `billing.payInvoice` becomes `<name>.payInvoice`. */
function renameContext<T>(
  definitions: Readonly<Record<string, T>>,
  name: string,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(definitions).map(([key, definition]) => [
      `${name}${key.slice(key.indexOf("."))}`,
      definition,
    ]),
  );
}

async function loadDefinitions({ context, name }: PackagedContext): Promise<PackagedDefinitions> {
  if (context instanceof URL) {
    return loadPackagedContext(fileURLToPath(context), name);
  }
  return {
    operations: renameContext(context.operations, name),
    pages: renameContext(context.pages, name),
    subscribers: renameContext(context.subscribers, name),
    sagas: renameContext(context.sagas, name),
  };
}

/** Loads the contexts of packages, and adds them to those of the app under their new names. */
export async function addPackages(
  own: LoadedContexts,
  packages: readonly PackagedContext[] = [],
): Promise<LoadedContexts> {
  assertDistinct(packages);
  const ownNames = contextNamesOf(own);
  let all = own;
  for (const packaged of packages) {
    const { name, contract } = packaged;
    if (ownNames.has(name)) {
      throw new Error(`The app already has a context "${name}". Give the package another name.`);
    }
    const added = await loadDefinitions(packaged);
    all = {
      operations: { ...all.operations, ...added.operations },
      pages: { ...all.pages, ...added.pages },
      subscribers: { ...all.subscribers, ...added.subscribers },
      sagas: { ...all.sagas, ...added.sagas },
      contracts: { ...all.contracts, [name]: contract },
    };
  }
  return all;
}
