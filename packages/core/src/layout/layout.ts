export const CONTEXT_FOLDERS = Object.freeze([
  "domain",
  "ports",
  "access",
  "operations",
  "pages",
  "adapters",
  "subscribers",
  "sagas",
] as const);

export type ContextFolder = (typeof CONTEXT_FOLDERS)[number];
/**
 * `index` is the `contract()` of a context, `schemas` the schemas that it offers, and `package`
 * the `contextPackage()` that shares the context with other apps.
 */
export type ContextLayer = ContextFolder | "events" | "schemas" | "index" | "package";

export interface ParsedOperationPath {
  readonly context: string;
  readonly operation: string;
  readonly rpcName: string;
}

export interface ParsedPagePath {
  readonly context: string;
  readonly page: string;
  readonly pageName: string;
  readonly slug: string;
}

export interface ParsedSubscriberPath {
  readonly context: string;
  readonly subscriber: string;
  readonly subscriberName: string;
  readonly slug: string;
}

export interface ParsedSagaPath {
  readonly context: string;
  readonly saga: string;
  readonly sagaName: string;
  readonly slug: string;
}

export interface ParsedStepPath {
  readonly context: string;
  /** The saga that the step belongs to. */
  readonly saga: string;
  readonly step: string;
}

export interface ParsedContextLocation {
  readonly context: string;
  readonly layer: ContextLayer;
}

/**
 * What a file under `src/contexts/` or `src/pages/` is. `entry` files are discovered and
 * exposed; `support` files are only imported.
 */
export type ContextFile =
  | {
      readonly kind: "entry";
      readonly entry: "operation" | "page" | "subscriber" | "saga" | "contract";
      /** `<context>.<exportName>`, only `<exportName>` under `src/pages/`, or `<context>` for a contract. */
      readonly name: string;
      /** The one value the file must export: its file name in camelCase, or its context in PascalCase. */
      readonly exportName: string;
    }
  | { readonly kind: "support" }
  | { readonly kind: "misplaced"; readonly reason: string };

/** Adapters that apps use by default. Other files in `adapters/` are only imported. */
const ADAPTER_PATH_PATTERN =
  /(?:^|\/)[a-z][a-z0-9-]*\/adapters\/(?:[^/]+\/)*[a-z][a-z0-9-]*\.adapter\.(?:ts|mts|js|mjs)$/;
/** Where the roles of the application are defined. Contexts share them. */
const ROLES_FILE_PATTERN = /^src\/access\/roles\.(?:ts|mts|js|mjs)$/;
/** Where code without I/O goes that several contexts need. Every layer may import it. */
const SHARED_FILE_PATTERN = /^src\/shared\//;
const LAYERS_WITH_ROLES: ReadonlySet<ContextLayer> = new Set([
  "access",
  "operations",
  "pages",
  "adapters",
]);

const CONTEXT_FOLDER_SET = new Set<string>(CONTEXT_FOLDERS);
/** The files that belong directly inside a context. */
const ROOT_FILE_PATTERN = /^(events|schemas|index|package)\.(?:ts|mts|js|mjs)$/;
const OPERATION_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/operations\/([a-z][a-z0-9-]*)\.op\.(?:ts|mts|js|mjs)$/;
const PAGE_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/pages\/([a-z][a-z0-9-]*)\.page\.(?:ts|mts|js|mjs)$/;
const SUBSCRIBER_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/subscribers\/([a-z][a-z0-9-]*)\.subscriber\.(?:ts|mts|js|mjs)$/;
/** The folder and the file have the same name. */
const SAGA_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/sagas\/([a-z][a-z0-9-]*)\/\2\.saga\.(?:ts|mts|js|mjs)$/;
const SAGA_STATE_PATTERN = /(?:^|\/)sagas\/([a-z][a-z0-9-]*)\/\1\.state\.(?:ts|mts|js|mjs)$/;
const STEP_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/sagas\/([a-z][a-z0-9-]*)\/steps\/([a-z][a-z0-9-]*)\.step\.(?:ts|mts|js|mjs)$/;

const CONTEXT_NAME_PATTERN = /^[a-z][a-z0-9-]*$/;
export const MODULE_FILE_PATTERN = /\.[cm]?[jt]sx?$/;
export const NON_SOURCE_MODULE_PATTERN = /\.(?:d|test|spec)\.[cm]?[jt]sx?$/;
const IDENTIFIER_PATTERN = /^[a-z][A-Za-z0-9]*$/;
const RESERVED_WORDS = new Set(
  (
    "await break case catch class const continue debugger default delete do else enum export " +
    "extends false finally for function if implements import in instanceof interface let new " +
    "null package private protected public return static super switch this throw true try " +
    "typeof var void while with yield"
  ).split(" "),
);
export const SUPPORT_FILE: ContextFile = Object.freeze({ kind: "support" });

const SAME_CONTEXT_IMPORTS: Readonly<Record<ContextLayer, readonly ContextLayer[]>> = Object.freeze({
  domain: Object.freeze(["domain"] as const),
  events: Object.freeze(["domain", "events"] as const),
  schemas: Object.freeze([] as const),
  index: Object.freeze(["events", "schemas"] as const),
  package: Object.freeze(["domain", "ports", "adapters", "index"] as const),
  ports: Object.freeze(["domain", "ports"] as const),
  access: Object.freeze(["domain", "ports", "access"] as const),
  operations: Object.freeze(["domain", "ports", "access", "events", "schemas"] as const),
  pages: Object.freeze(["domain", "ports", "access", "pages"] as const),
  subscribers: Object.freeze(["domain", "ports", "events"] as const),
  sagas: Object.freeze(["domain", "ports", "events", "sagas"] as const),
  adapters: Object.freeze(["domain", "ports", "adapters"] as const),
});

const CROSS_CONTEXT_IMPORTS: Readonly<Record<ContextLayer, readonly ContextLayer[]>> =
  Object.freeze({
    domain: Object.freeze([] as const),
    events: Object.freeze([] as const),
    schemas: Object.freeze([] as const),
    index: Object.freeze([] as const),
    package: Object.freeze([] as const),
    ports: Object.freeze([] as const),
    access: Object.freeze([] as const),
    operations: Object.freeze([] as const),
    pages: Object.freeze([] as const),
    subscribers: Object.freeze(["events", "index"] as const),
    sagas: Object.freeze(["events", "index"] as const),
    adapters: Object.freeze(["index"] as const),
  });

export function kebabToCamel(segment: string): string {
  return segment.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

/** The reverse of `kebabToCamel()`. */
export function camelToKebab(name: string): string {
  return name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
}

export function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

export function stripProjectRoot(normalizedFile: string, projectRoot?: string): string | null {
  if (!projectRoot) {
    return normalizedFile;
  }

  const normalizedRoot = normalizePath(projectRoot).replace(/\/+$/, "");
  if (normalizedRoot.length === 0) {
    return normalizedFile;
  }

  if (normalizedFile === normalizedRoot) {
    return null;
  }

  if (normalizedFile.startsWith(`${normalizedRoot}/`)) {
    return normalizedFile.slice(normalizedRoot.length + 1);
  }

  const isAbsolute = normalizedFile.startsWith("/") || /^[A-Za-z]:\//.test(normalizedFile);
  return isAbsolute ? null : normalizedFile;
}

export function misplaced(reason: string): ContextFile {
  return { kind: "misplaced", reason };
}

export function classifyEntry(
  entry: "operation" | "page" | "subscriber" | "saga",
  name: string | undefined,
  expectedPath: string,
): ContextFile {
  if (name === undefined) {
    return misplaced(`Only "${expectedPath}" files, with a kebab-case name, belong here.`);
  }
  const exportName = name.slice(name.indexOf(".") + 1);
  if (!IDENTIFIER_PATTERN.test(exportName) || RESERVED_WORDS.has(exportName)) {
    return misplaced(`"${exportName}" cannot be an export name. Choose a more specific file name.`);
  }
  return { kind: "entry", entry, name, exportName };
}

type RootLayer = Extract<ContextLayer, "events" | "schemas" | "index" | "package">;

function parseRootLayer(fileName: string): RootLayer | null {
  return (ROOT_FILE_PATTERN.exec(fileName)?.[1] as RootLayer | undefined) ?? null;
}

function classifyRootFile(contextName: string, layer: RootLayer | null): ContextFile {
  if (layer === null) {
    return misplaced(
      "Only index.ts, schemas.ts, events.ts, and package.ts may be directly inside a context.",
    );
  }
  if (layer !== "index") {
    return SUPPORT_FILE;
  }
  const name = kebabToCamel(contextName);
  const exportName = name.charAt(0).toUpperCase() + name.slice(1);
  return { kind: "entry", entry: "contract", name, exportName };
}

export const ContextLayout = Object.freeze({
  CONTEXT_FOLDERS,
  SAME_CONTEXT_IMPORTS,
  CROSS_CONTEXT_IMPORTS,

  /** Returns `null` for files outside `src/contexts/` and for tests. */
  parseLocation(filePath: string, projectRoot?: string): ParsedContextLocation | null {
    const normalizedFile = normalizePath(filePath);
    const relativePath = stripProjectRoot(normalizedFile, projectRoot);
    if (relativePath === null) {
      return null;
    }

    const [sourceDir, contextsDir, ...segments] = relativePath.split("/").filter(Boolean);
    if (
      sourceDir !== "src" ||
      contextsDir !== "contexts" ||
      segments.length < 2 ||
      NON_SOURCE_MODULE_PATTERN.test(relativePath)
    ) {
      return null;
    }

    const contextName = segments[0]!;
    const second = segments[1]!;

    const rootLayer = segments.length === 2 ? parseRootLayer(second) : null;
    if (rootLayer) {
      return Object.freeze({ context: contextName, layer: rootLayer });
    }

    if (CONTEXT_FOLDER_SET.has(second)) {
      return Object.freeze({ context: contextName, layer: second as ContextFolder });
    }

    return null;
  },

  /** `path` is relative to the contexts directory, such as `ordering/domain/order.ts`. */
  classify(path: string): ContextFile {
    const normalized = normalizePath(path);
    if (!MODULE_FILE_PATTERN.test(normalized) || NON_SOURCE_MODULE_PATTERN.test(normalized)) {
      return SUPPORT_FILE;
    }

    const [contextName = "", layer = "", ...rest] = normalized.split("/");
    if (layer === "") {
      return misplaced("Files must be inside a context, such as <context>/domain/.");
    }
    if (!CONTEXT_NAME_PATTERN.test(contextName)) {
      return misplaced(`Context name "${contextName}" must be kebab-case.`);
    }
    if (rest.length === 0) {
      return classifyRootFile(contextName, parseRootLayer(layer));
    }

    switch (layer) {
      case "operations":
        return classifyEntry(
          "operation",
          ContextLayout.parseOperationPath(normalized)?.rpcName,
          "operations/<name>.op.ts",
        );
      case "pages":
        // Subfolders hold components for `view`.
        if (rest.length > 1 && !normalized.includes(".page.")) {
          return SUPPORT_FILE;
        }
        return classifyEntry(
          "page",
          ContextLayout.parsePagePath(normalized)?.pageName,
          "pages/<name>.page.ts",
        );
      case "subscribers":
        return classifyEntry(
          "subscriber",
          ContextLayout.parseSubscriberPath(normalized)?.subscriberName,
          "subscribers/<name>.subscriber.ts",
        );
      case "sagas":
        if (SAGA_STATE_PATTERN.test(normalized) || ContextLayout.parseStepPath(normalized)) {
          return SUPPORT_FILE;
        }
        return classifyEntry(
          "saga",
          ContextLayout.parseSagaPath(normalized)?.sagaName,
          'sagas/<name>/<name>.saga.ts", "<name>.state.ts", and "steps/<step>.step.ts',
        );
      case "adapters":
        return normalized.includes(".adapter.") && !ContextLayout.isAdapterFile(normalized)
          ? misplaced('Expected "adapters/<name>.adapter.ts", with a kebab-case name.')
          : SUPPORT_FILE;
      default:
        return CONTEXT_FOLDER_SET.has(layer)
          ? SUPPORT_FILE
          : misplaced(`Unknown folder "${layer}". Expected one of: ${CONTEXT_FOLDERS.join(", ")}.`);
    }
  },

  parseOperationPath(filePath: string): ParsedOperationPath | null {
    const normalized = normalizePath(filePath);
    const match = OPERATION_PATH_PATTERN.exec(normalized);
    if (!match) {
      return null;
    }

    const context = kebabToCamel(match[1]!);
    const operation = kebabToCamel(match[2]!);

    return Object.freeze({
      context,
      operation,
      rpcName: `${context}.${operation}`,
    });
  },

  operationRpcName(filePath: string): string {
    const parsed = ContextLayout.parseOperationPath(filePath);
    if (!parsed) {
      throw new Error(
        `Invalid operation file path "${filePath}". Expected "<context>/operations/<kebab-name>.op.ts".`,
      );
    }
    return parsed.rpcName;
  },

  parsePagePath(filePath: string): ParsedPagePath | null {
    const normalized = normalizePath(filePath);
    const match = PAGE_PATH_PATTERN.exec(normalized);
    if (!match) {
      return null;
    }

    const context = kebabToCamel(match[1]!);
    const slug = match[2]!;
    const page = kebabToCamel(slug);

    return Object.freeze({
      context,
      page,
      pageName: `${context}.${page}`,
      slug,
    });
  },

  parseSubscriberPath(filePath: string): ParsedSubscriberPath | null {
    const normalized = normalizePath(filePath);
    const match = SUBSCRIBER_PATH_PATTERN.exec(normalized);
    if (!match) {
      return null;
    }

    const context = kebabToCamel(match[1]!);
    const slug = match[2]!;
    const subscriber = kebabToCamel(slug);

    return Object.freeze({
      context,
      subscriber,
      subscriberName: `${context}.${subscriber}`,
      slug,
    });
  },

  parseSagaPath(filePath: string): ParsedSagaPath | null {
    const match = SAGA_PATH_PATTERN.exec(normalizePath(filePath));
    if (!match) {
      return null;
    }

    const context = kebabToCamel(match[1]!);
    const slug = match[2]!;
    const saga = kebabToCamel(slug);

    return Object.freeze({ context, saga, sagaName: `${context}.${saga}`, slug });
  },

  parseStepPath(filePath: string): ParsedStepPath | null {
    const match = STEP_PATH_PATTERN.exec(normalizePath(filePath));
    if (!match) {
      return null;
    }
    return Object.freeze({
      context: kebabToCamel(match[1]!),
      saga: kebabToCamel(match[2]!),
      step: kebabToCamel(match[3]!),
    });
  },

  /** Whether a file is `adapters/<name>.adapter.ts`, whose adapters `app()` finds. */
  isAdapterFile(filePath: string): boolean {
    return ADAPTER_PATH_PATTERN.test(normalizePath(filePath));
  },

  /** Whether a file is `src/access/roles.ts`, the only place for `defineRoles()`. */
  isRolesFile(filePath: string, projectRoot?: string): boolean {
    const relativePath = stripProjectRoot(normalizePath(filePath), projectRoot);
    return relativePath !== null && ROLES_FILE_PATTERN.test(relativePath);
  },

  /** Whether a file is a module under `src/shared/`, and not a test. */
  isSharedFile(filePath: string, projectRoot?: string): boolean {
    const relativePath = stripProjectRoot(normalizePath(filePath), projectRoot);
    return (
      relativePath !== null &&
      SHARED_FILE_PATTERN.test(relativePath) &&
      !NON_SOURCE_MODULE_PATTERN.test(relativePath)
    );
  },

  /** Whether a layer of any context may import `src/access/roles.ts`. */
  mayImportRoles(layer: ContextLayer): boolean {
    return LAYERS_WITH_ROLES.has(layer);
  },

  isImportAllowed(from: ContextLayer, to: ContextLayer, sameContext: boolean): boolean {
    const allowed = sameContext ? SAME_CONTEXT_IMPORTS[from] : CROSS_CONTEXT_IMPORTS[from];
    return allowed.includes(to);
  },
});
