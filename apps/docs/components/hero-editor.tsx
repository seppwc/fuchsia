import React, { useState } from "react";

type TokenType = "plain" | "kw" | "fn" | "str" | "prop" | "type";

interface Token {
  text: string;
  type: TokenType;
}

interface EditorFile {
  path: string;
  layer: string;
  source: string;
}

type TreeNode =
  | { kind: "folder"; path: string; label: string; children: TreeNode[] }
  | { kind: "file"; path: string; label: string };

const TOKEN_PATTERN =
  /(?<str>"[^"]*")|(?<kw>\b(?:import|export|default|from|const|async|await|return|if|new|as|type|null|true|false)\b(?!\s*:))|(?<prop>\b[a-z]\w*(?=\s*:))|(?<fn>\b[a-z]\w*(?=\())|(?<type>\b(?:[A-Z]\w*|string|number|boolean|void|\d+)\b)/g;

function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  let cursor = 0;
  for (const match of Array.from(line.matchAll(TOKEN_PATTERN))) {
    const start = match.index ?? 0;
    if (start > cursor) {
      tokens.push({ text: line.slice(cursor, start), type: "plain" });
    }
    const [type] = Object.entries(match.groups ?? {}).find(
      ([, text]) => text !== undefined,
    ) ?? ["plain"];
    tokens.push({ text: match[0], type: type as TokenType });
    cursor = start + match[0].length;
  }
  if (cursor < line.length) {
    tokens.push({ text: line.slice(cursor), type: "plain" });
  }
  return tokens;
}

interface CodeLineProps {
  source: string;
  lineNumber: number;
  className?: string;
}

/** One line of TypeScript, with its number and syntax colours. */
export function CodeLine({ source, lineNumber, className = "" }: CodeLineProps) {
  const tokens = tokenizeLine(source);
  return (
    <div className={`fuchsia-hero-editor-line ${className}`.trim()}>
      <span className="fuchsia-hero-editor-linenum">{lineNumber}</span>
      <span className="fuchsia-hero-editor-linetext">
        {tokens.length === 0
          ? " "
          : tokens.map((token, index) => (
              <span key={index} className={`fuchsia-tok-${token.type}`}>
                {token.text}
              </span>
            ))}
      </span>
    </div>
  );
}

function buildFileTree(files: EditorFile[]): TreeNode[] {
  const roots: TreeNode[] = [];
  for (const file of files) {
    const segments = file.path.split("/");
    let siblings = roots;
    segments.forEach((label, index) => {
      const path = segments.slice(0, index + 1).join("/");
      if (index === segments.length - 1) {
        siblings.push({ kind: "file", path, label });
        return;
      }
      let folder = siblings.find((node) => node.path === path);
      if (!folder) {
        folder = { kind: "folder", path, label, children: [] };
        siblings.push(folder);
      }
      if (folder.kind === "folder") {
        siblings = folder.children;
      }
    });
  }
  return roots;
}

const EDITOR_FILES: EditorFile[] = [
  {
    path: "src/contexts/ticketing/domain/venue.ts",
    layer: "Pure Domain",
    source: `import { aggregate, event, t } from "fuchsiajs";

export const SeatReserved = event(
  "SeatReserved",
  t.object({ venueId: t.id("venue"), seat: t.string(), memberId: t.string() }),
);

export const Venue = aggregate("Venue", {
  state: t.object({ id: t.id("venue"), seatsLeft: t.int().min(0) }),
  errors: { soldOut: t.object({ venueId: t.id("venue") }) },
  actions: {
    reserve({ state, fail, emit }, seat: string, memberId: string) {
      if (state.seatsLeft === 0) return fail.soldOut({ venueId: state.id });
      emit(SeatReserved.create({ venueId: state.id, seat, memberId }));
      return { ...state, seatsLeft: state.seatsLeft - 1 };
    },
  },
});`,
  },
  {
    path: "src/contexts/ticketing/ports/venue-repository.ts",
    layer: "Ports",
    source: `import { repository } from "fuchsiajs";
import { Venue } from "../domain/venue.ts";

export const VenueRepository = repository(Venue);`,
  },
  {
    path: "src/contexts/ticketing/ports/venue-lookup.ts",
    layer: "Ports",
    source: `import { readPort } from "fuchsiajs";

export const VenueLookup = readPort<{
  findSummary(
    venueId: string,
  ): Promise<{ seatsLeft: number; membersOnly: boolean } | null>;
}>("VenueLookup");`,
  },
  {
    path: "src/contexts/ticketing/access/can-reserve.ts",
    layer: "Access Guard",
    source: `import { defineRoles, guard, t } from "fuchsiajs";
import { VenueLookup } from "../ports/venue-lookup.ts";

export const roles = defineRoles("guest", "member");

export const canReserve = guard({
  access: roles.any("guest", "member"),
  input: t.object({ venueId: t.id("venue") }),
  uses: { venueLookup: VenueLookup },
  async check({ input, actor, uses, deny }) {
    const venue = await uses.venueLookup.findSummary(input.venueId);
    if (!venue) return deny.notFound();
    if (venue.membersOnly && actor.role === "guest") {
      return deny.forbidden();
    }
    return venue;
  },
});`,
  },
  {
    path: "src/contexts/ticketing/operations/reserve-seat.op.ts",
    layer: "Command",
    source: `import { command, t, type Id } from "fuchsiajs";
import { canReserve } from "../access/can-reserve.ts";
import { SeatReserved, Venue } from "../domain/venue.ts";
import { VenueRepository } from "../ports/venue-repository.ts";

const venueId = "ven_1" as Id<"venue">;

export const reserveSeat = command({
  access: canReserve,
  input: t.object({ venueId: t.id("venue"), seat: t.string() }),
  output: t.object({ remaining: t.int() }),
  errors: {
    ...Venue.errors.pick("soldOut"),
    venueNotFound: t.object({}),
  },
  uses: { venueRepository: VenueRepository },
  async run({ input, actor, uses, ok, fail }) {
    const venue = await uses.venueRepository.get(input.venueId);
    if (!venue) return fail.venueNotFound({});
    const reserved = Venue.reserve(venue, input.seat, actor.id);
    if (!reserved.ok) return reserved;
    await uses.venueRepository.save(reserved.value);
    return ok({ remaining: reserved.value.state.seatsLeft });
  },
  examples: [
    {
      name: "reserves an available seat",
      actor: { id: "usr_7", role: "member" },
      input: { venueId, seat: "A12" },
      given: {
        venueLookup: { findSummary: { seatsLeft: 42, membersOnly: true } },
        venueRepository: { get: Venue.create({ id: venueId, seatsLeft: 42 }) },
      },
      expect: {
        output: { remaining: 41 },
        saved: { id: venueId, seatsLeft: 41 },
        events: [
          SeatReserved.create({ venueId, seat: "A12", memberId: "usr_7" }),
        ],
      },
    },
  ],
});`,
  },
  {
    path: "src/contexts/ticketing/operations/get-venue.op.ts",
    layer: "Read Query",
    source: `import { query, t, type Id } from "fuchsiajs";
import { roles } from "../access/can-reserve.ts";
import { VenueLookup } from "../ports/venue-lookup.ts";

export const getVenue = query({
  access: roles.any("guest", "member"),
  input: t.object({ venueId: t.id("venue") }),
  output: t.object({ seatsLeft: t.int() }),
  errors: { venueNotFound: t.object({}) },
  uses: { venueLookup: VenueLookup },
  async run({ input, uses, ok, fail }) {
    const venue = await uses.venueLookup.findSummary(input.venueId);
    if (!venue) return fail.venueNotFound({});
    return ok({ seatsLeft: venue.seatsLeft });
  },
  examples: [
    {
      name: "returns remaining seats",
      actor: { id: "usr_7", role: "member" },
      input: { venueId: "ven_1" as Id<"venue"> },
      given: {
        venueLookup: { findSummary: { seatsLeft: 42, membersOnly: false } },
      },
      expect: { output: { seatsLeft: 42 } },
    },
  ],
});`,
  },
  {
    path: "src/contexts/ticketing/adapters/pg-venues.ts",
    layer: "Adapter",
    source: `import { adapter } from "fuchsiajs";
import { db } from "../../../infra/postgres.ts";
import { Venue } from "../domain/venue.ts";
import { VenueLookup } from "../ports/venue-lookup.ts";
import { VenueRepository } from "../ports/venue-repository.ts";

export const pgVenueRepository = adapter(VenueRepository, {
  async get(id) {
    const row = await db.findVenue(id);
    return row ? Venue.rehydrate(row.state, row.version) : null;
  },
  async save(venue, tx, events) {
    const updated = await db.saveVenueVersioned(venue, tx);
    if (!updated) return { ok: false, error: "conflict" };
    await db.appendOutbox(events, tx);
  },
});

export const pgVenueLookup = adapter(VenueLookup, {
  findSummary: (venueId) => db.findVenueSummary(venueId),
});`,
  },
  {
    path: "src/contexts/ticketing/events.ts",
    layer: "Context Contract",
    source: `export { SeatReserved } from "./domain/venue.ts";`,
  },
  {
    path: "src/contexts/notifications/ports/mailer.ts",
    layer: "Ports",
    source: `import { writePort } from "fuchsiajs";

export const Mailer = writePort<{
  sendPass(memberId: string, seat: string): Promise<void>;
}>("Mailer");`,
  },
  {
    path: "src/contexts/notifications/policies/send-pass.policy.ts",
    layer: "Post-Commit Policy",
    source: `import { policy } from "fuchsiajs";
import { SeatReserved } from "../../ticketing/events.ts";
import { Mailer } from "../ports/mailer.ts";

export const sendPass = policy({
  on: SeatReserved,
  uses: { mailer: Mailer },
  async run({ event, uses }) {
    await uses.mailer.sendPass(event.payload.memberId, event.payload.seat);
  },
});`,
  },
  {
    path: "src/contexts/notifications/adapters/smtp-mailer.ts",
    layer: "Adapter",
    source: `import { adapter } from "fuchsiajs";
import { smtp } from "../../../infra/smtp.ts";
import { Mailer } from "../ports/mailer.ts";

export const smtpMailer = adapter(Mailer, {
  async sendPass(memberId, seat) {
    await smtp.sendMail({ to: memberId, subject: "Your seat: " + seat });
  },
});`,
  },
  {
    path: "src/app.ts",
    layer: "Composition Root",
    source: `import { fileURLToPath } from "node:url";
import { serve } from "fuchsiajs";
import { smtpMailer } from "./contexts/notifications/adapters/smtp-mailer.ts";
import { pgVenueLookup, pgVenueRepository } from "./contexts/ticketing/adapters/pg-venues.ts";
import { verifySession } from "./infra/auth.ts";
import { pgTransaction } from "./infra/postgres.ts";

await serve({
  contexts: fileURLToPath(new URL("./contexts", import.meta.url)),
  port: 3000,
  authenticate: verifySession,
  transaction: pgTransaction,
  adapters: [pgVenueRepository, pgVenueLookup, smtpMailer],
});`,
  },
];

const DEFAULT_FILE_PATH =
  "src/contexts/ticketing/operations/reserve-seat.op.ts";

const FILE_TREE = buildFileTree(EDITOR_FILES);

export function HeroEditor() {
  const [activePath, setActivePath] = useState<string>(DEFAULT_FILE_PATH);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const activeFile =
    EDITOR_FILES.find((file) => file.path === activePath) ?? EDITOR_FILES[0];

  const toggleFolder = (folderId: string) => {
    setCollapsed((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const renderTree = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      if (node.kind === "folder") {
        const isCollapsed = Boolean(collapsed[node.path]);
        return (
          <React.Fragment key={node.path}>
            <li style={{ paddingLeft: `${depth * 12 + 8}px` }}>
              <button
                type="button"
                aria-expanded={!isCollapsed}
                className="fuchsia-hero-tree-folder-btn"
                onClick={() => toggleFolder(node.path)}
              >
                <span className="fuchsia-hero-tree-chevron" aria-hidden="true">
                  {isCollapsed ? "▸" : "▾"}
                </span>
                <span>{node.label}</span>
              </button>
            </li>
            {!isCollapsed && renderTree(node.children, depth + 1)}
          </React.Fragment>
        );
      }

      const isActive = node.path === activeFile.path;
      return (
        <li key={node.path} style={{ paddingLeft: `${depth * 12 + 8}px` }}>
          <button
            type="button"
            className={`fuchsia-hero-tree-btn${isActive ? " is-active" : ""}`}
            onClick={() => setActivePath(node.path)}
          >
            <span className="fuchsia-hero-tree-badge">TS</span>
            <span>{node.label}</span>
          </button>
        </li>
      );
    });

  return (
    <div className="fuchsia-hero-editor-scene">
      <div className="fuchsia-hero-editor">
        <div className="fuchsia-hero-editor-header">
          <div className="fuchsia-hero-editor-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="fuchsia-hero-editor-path">{activeFile.path}</div>
          <div className="fuchsia-hero-editor-status">
            <span className="fuchsia-hero-editor-status-dot" />
            {activeFile.layer}
          </div>
        </div>
        <div className="fuchsia-hero-editor-body">
          <aside
            className="fuchsia-hero-sidebar"
            aria-label="Project structure"
          >
            <div className="fuchsia-hero-sidebar-title">Explorer</div>
            <ul className="fuchsia-hero-tree">{renderTree(FILE_TREE, 0)}</ul>
          </aside>
          <pre className="fuchsia-hero-editor-code">
            <code>
              {activeFile.source.split("\n").map((line, index) => (
                <CodeLine key={index} source={line} lineNumber={index + 1} />
              ))}
            </code>
          </pre>
        </div>
        <div className="fuchsia-hero-editor-footer">
          <span className="fuchsia-hero-editor-cmd">$ fuchsia check</span>
          <span className="fuchsia-hero-editor-check-ok">
            Check passed: 2/2 examples passed
          </span>
        </div>
      </div>
    </div>
  );
}
