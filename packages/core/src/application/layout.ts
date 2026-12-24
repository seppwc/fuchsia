export const CONTEXT_FOLDERS = Object.freeze([
  "domain",
  "ports",
  "access",
  "operations",
  "pages",
  "adapters",
  "policies",
] as const);

export type ContextFolder = (typeof CONTEXT_FOLDERS)[number];
export type ContextLayer = ContextFolder | "events";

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

export interface ParsedPolicyPath {
  readonly context: string;
  readonly policy: string;
  readonly policyName: string;
  readonly slug: string;
}

export interface ParsedContextLocation {
  readonly context: string;
  readonly layer: ContextLayer;
}

const CONTEXT_FOLDER_SET = new Set<string>(CONTEXT_FOLDERS);
const EVENTS_FILE_PATTERN = /^events\.(?:ts|mts|js|mjs)$/;
const OPERATION_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/operations\/([a-z][a-z0-9-]*)\.op\.(?:ts|mts|js|mjs)$/;
const PAGE_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/pages\/([a-z][a-z0-9-]*)\.page\.(?:ts|mts|js|mjs)$/;
const POLICY_PATH_PATTERN =
  /(?:^|\/)([a-z][a-z0-9-]*)\/policies\/([a-z][a-z0-9-]*)\.policy\.(?:ts|mts|js|mjs)$/;

const SAME_CONTEXT_IMPORTS: Readonly<Record<ContextLayer, readonly ContextLayer[]>> = Object.freeze({
  domain: Object.freeze(["domain"] as const),
  events: Object.freeze(["domain", "events"] as const),
  ports: Object.freeze(["domain", "ports"] as const),
  access: Object.freeze(["domain", "ports", "access"] as const),
  operations: Object.freeze(["domain", "ports", "access", "events"] as const),
  pages: Object.freeze(["domain", "ports", "access"] as const),
  policies: Object.freeze(["domain", "ports", "events"] as const),
  adapters: Object.freeze(["domain", "ports", "adapters"] as const),
});

const CROSS_CONTEXT_IMPORTS: Readonly<Record<ContextLayer, readonly ContextLayer[]>> =
  Object.freeze({
    domain: Object.freeze([] as const),
    events: Object.freeze([] as const),
    ports: Object.freeze([] as const),
    access: Object.freeze([] as const),
    operations: Object.freeze([] as const),
    pages: Object.freeze([] as const),
    policies: Object.freeze(["events"] as const),
    adapters: Object.freeze([] as const),
  });

function kebabToCamel(segment: string): string {
  return segment.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function stripProjectRoot(normalizedFile: string, projectRoot?: string): string | null {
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

export const ContextLayout = Object.freeze({
  CONTEXT_FOLDERS,
  SAME_CONTEXT_IMPORTS,
  CROSS_CONTEXT_IMPORTS,

  parseLocation(filePath: string, projectRoot?: string): ParsedContextLocation | null {
    const normalizedFile = normalizePath(filePath);
    const relativePath = stripProjectRoot(normalizedFile, projectRoot);
    if (relativePath === null) {
      return null;
    }

    let segments = relativePath.split("/").filter(Boolean);
    if (segments[0] === "src" && segments[1] === "contexts") {
      segments = segments.slice(2);
    } else if (segments[0] === "contexts") {
      segments = segments.slice(1);
    }

    if (segments.length < 2) {
      return null;
    }

    const contextName = segments[0]!;
    const second = segments[1]!;

    if (segments.length === 2 && EVENTS_FILE_PATTERN.test(second)) {
      return Object.freeze({ context: contextName, layer: "events" });
    }

    if (CONTEXT_FOLDER_SET.has(second)) {
      return Object.freeze({ context: contextName, layer: second as ContextFolder });
    }

    return null;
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

  parsePolicyPath(filePath: string): ParsedPolicyPath | null {
    const normalized = normalizePath(filePath);
    const match = POLICY_PATH_PATTERN.exec(normalized);
    if (!match) {
      return null;
    }

    const context = kebabToCamel(match[1]!);
    const slug = match[2]!;
    const policy = kebabToCamel(slug);

    return Object.freeze({
      context,
      policy,
      policyName: `${context}.${policy}`,
      slug,
    });
  },

  isImportAllowed(from: ContextLayer, to: ContextLayer, sameContext: boolean): boolean {
    const allowed = sameContext ? SAME_CONTEXT_IMPORTS[from] : CROSS_CONTEXT_IMPORTS[from];
    return allowed.includes(to);
  },
});
