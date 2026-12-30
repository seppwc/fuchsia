import { fileURLToPath } from "node:url";
import { loadPackagedContext, type LoadedContexts } from "../../node/context-loader";
import type { PackagedContext } from "./context-package";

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

/** Loads the contexts of packages, and adds them to those of the app under their new names. */
export async function addPackages(
  own: LoadedContexts,
  packages: readonly PackagedContext[] = [],
): Promise<LoadedContexts> {
  assertDistinct(packages);
  const ownNames = contextNamesOf(own);
  let all = own;
  for (const { name, contract, context } of packages) {
    if (ownNames.has(name)) {
      throw new Error(`The app already has a context "${name}". Give the package another name.`);
    }
    const added = await loadPackagedContext(fileURLToPath(context), name);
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
