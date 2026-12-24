import React, { useState } from "react";

type TokenType =
  | "plain"
  | "kw"
  | "fn"
  | "str"
  | "prop"
  | "type"
  | "punct"
  | "comment";

interface Token {
  text: string;
  type: TokenType;
}

const t = (text: string, type: TokenType = "plain"): Token => ({ text, type });

interface EditorTab {
  id: string;
  filename: string;
  path: string;
  layer: string;
  lines: Token[][];
}

type TreeNode =
  | {
      id: string;
      label: string;
      kind: "folder";
      children: TreeNode[];
    }
  | {
      id: string;
      label: string;
      kind: "file";
      tabId: string;
    };

const FILE_TREE: TreeNode[] = [
  {
    id: "src",
    label: "src",
    kind: "folder",
    children: [
      {
        id: "src/contexts",
        label: "contexts",
        kind: "folder",
        children: [
          {
            id: "src/contexts/ticketing",
            label: "ticketing",
            kind: "folder",
            children: [
              {
                id: "src/contexts/ticketing/domain",
                label: "domain",
                kind: "folder",
                children: [
                  {
                    id: "domain",
                    label: "venue.aggregate.ts",
                    kind: "file",
                    tabId: "domain",
                  },
                ],
              },
              {
                id: "src/contexts/ticketing/ports",
                label: "ports",
                kind: "folder",
                children: [
                  {
                    id: "port",
                    label: "venues.port.ts",
                    kind: "file",
                    tabId: "port",
                  },
                ],
              },
              {
                id: "src/contexts/ticketing/guards",
                label: "guards",
                kind: "folder",
                children: [
                  {
                    id: "guard",
                    label: "canReserve.guard.ts",
                    kind: "file",
                    tabId: "guard",
                  },
                ],
              },
              {
                id: "src/contexts/ticketing/operations",
                label: "operations",
                kind: "folder",
                children: [
                  {
                    id: "command",
                    label: "reserveSeat.command.ts",
                    kind: "file",
                    tabId: "command",
                  },
                  {
                    id: "query",
                    label: "getVenue.query.ts",
                    kind: "file",
                    tabId: "query",
                  },
                ],
              },
              {
                id: "src/contexts/ticketing/adapters",
                label: "adapters",
                kind: "folder",
                children: [
                  {
                    id: "pgAdapter",
                    label: "pgVenues.adapter.ts",
                    kind: "file",
                    tabId: "pgAdapter",
                  },
                ],
              },
              {
                id: "events",
                label: "events.ts",
                kind: "file",
                tabId: "events",
              },
            ],
          },
          {
            id: "src/contexts/notifications",
            label: "notifications",
            kind: "folder",
            children: [
              {
                id: "src/contexts/notifications/policies",
                label: "policies",
                kind: "folder",
                children: [
                  {
                    id: "policy",
                    label: "sendPass.policy.ts",
                    kind: "file",
                    tabId: "policy",
                  },
                ],
              },
              {
                id: "src/contexts/notifications/adapters",
                label: "adapters",
                kind: "folder",
                children: [
                  {
                    id: "smtpAdapter",
                    label: "smtpMailer.adapter.ts",
                    kind: "file",
                    tabId: "smtpAdapter",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        id: "main",
        label: "main.ts",
        kind: "file",
        tabId: "main",
      },
    ],
  },
];

const TABS: EditorTab[] = [
  {
    id: "command",
    filename: "reserveSeat.command.ts",
    path: "src/contexts/ticketing/operations/reserveSeat.command.ts",
    layer: "Command",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("command", "fn"),
        t(", "),
        t("t", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Venue", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../domain/venue.aggregate"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("canReserve", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../guards/canReserve.guard"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Venues", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../ports/venues.port"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("reserveSeat", "fn"),
        t(" = "),
        t("command", "fn"),
        t("({"),
      ],
      [t("  "), t("access", "prop"), t(": canReserve,")],
      [
        t("  "),
        t("input", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("object", "fn"),
        t("({ "),
        t("venueId", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("id", "fn"),
        t("("),
        t('"venue"', "str"),
        t("), "),
        t("seat", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("string", "fn"),
        t("() }),"),
      ],
      [
        t("  "),
        t("output", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("object", "fn"),
        t("({ "),
        t("remaining", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("int", "fn"),
        t("() }),"),
      ],
      [
        t("  "),
        t("errors", "prop"),
        t(": ["),
        t('"sold_out"', "str"),
        t("] "),
        t("as const", "kw"),
        t(","),
      ],
      [
        t("  "),
        t("uses", "prop"),
        t(": { "),
        t("venues", "prop"),
        t(": "),
        t("Venues", "type"),
        t("."),
        t("pick", "fn"),
        t("("),
        t('"save"', "str"),
        t(") },"),
      ],
      [
        t("  "),
        t("run", "prop"),
        t(": "),
        t("async", "kw"),
        t(" ({ subject: venue, input, actor, uses, fail }) => {"),
      ],
      [
        t("    "),
        t("const", "kw"),
        t(" next = "),
        t("Venue", "type"),
        t("."),
        t("reserve", "fn"),
        t("(venue, input.seat, actor.id);"),
      ],
      [
        t("    "),
        t("if", "kw"),
        t(" (!next.ok) "),
        t("return", "kw"),
        t(" "),
        t("fail", "fn"),
        t("(next.error);"),
      ],
      [
        t("    "),
        t("await", "kw"),
        t(" uses.venues."),
        t("save", "fn"),
        t("(next.value);"),
      ],
      [
        t("    "),
        t("return", "kw"),
        t(" { "),
        t("remaining", "prop"),
        t(": next.value.state.seatsLeft };"),
      ],
      [t("  },")],
      [t("  "), t("examples", "prop"), t(": [{")],
      [
        t("    "),
        t("name", "prop"),
        t(": "),
        t('"reserves an available seat"', "str"),
        t(","),
      ],
      [
        t("    "),
        t("actor", "prop"),
        t(": { "),
        t("id", "prop"),
        t(": "),
        t('"usr_7"', "str"),
        t(", "),
        t("role", "prop"),
        t(": "),
        t('"member"', "str"),
        t(" },"),
      ],
      [
        t("    "),
        t("input", "prop"),
        t(": { "),
        t("venueId", "prop"),
        t(": "),
        t('"ven_1"', "str"),
        t(", "),
        t("seat", "prop"),
        t(": "),
        t('"A12"', "str"),
        t(" },"),
      ],
      [
        t("    "),
        t("expect", "prop"),
        t(": { "),
        t("ok", "prop"),
        t(": "),
        t("true", "kw"),
        t(", "),
        t("output", "prop"),
        t(": { "),
        t("remaining", "prop"),
        t(": "),
        t("41", "type"),
        t(" } },"),
      ],
      [t("  }],")],
      [t("});")],
    ],
  },
  {
    id: "query",
    filename: "getVenue.query.ts",
    path: "src/contexts/ticketing/operations/getVenue.query.ts",
    layer: "Read Query",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("query", "fn"),
        t(", "),
        t("t", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("VenueRead", "type"),
        t(", "),
        t("roles", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../ports/venues.port"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("getVenue", "fn"),
        t(" = "),
        t("query", "fn"),
        t("({"),
      ],
      [
        t("  "),
        t("access", "prop"),
        t(": "),
        t("roles", "prop"),
        t("."),
        t("any", "fn"),
        t("("),
        t('"member"', "str"),
        t("),"),
      ],
      [
        t("  "),
        t("input", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("object", "fn"),
        t("({ "),
        t("venueId", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("id", "fn"),
        t("("),
        t('"venue"', "str"),
        t(") }),"),
      ],
      [
        t("  "),
        t("output", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("object", "fn"),
        t("({ "),
        t("seatsLeft", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("int", "fn"),
        t("() }),"),
      ],
      [
        t("  "),
        t("errors", "prop"),
        t(": ["),
        t('"not_found"', "str"),
        t("] "),
        t("as const", "kw"),
        t(","),
      ],
      [
        t("  "),
        t("uses", "prop"),
        t(": { "),
        t("venues", "prop"),
        t(": "),
        t("VenueRead", "type"),
        t(" },"),
      ],
      [
        t("  "),
        t("run", "prop"),
        t(": "),
        t("async", "kw"),
        t(" ({ input, uses, fail }) => {"),
      ],
      [
        t("    "),
        t("const", "kw"),
        t(" summary = "),
        t("await", "kw"),
        t(" uses.venues."),
        t("findSummary", "fn"),
        t("(input.venueId);"),
      ],
      [
        t("    "),
        t("if", "kw"),
        t(" (!summary) "),
        t("return", "kw"),
        t(" "),
        t("fail", "fn"),
        t("("),
        t('"not_found"', "str"),
        t(");"),
      ],
      [t("    "), t("return", "kw"), t(" summary;")],
      [t("  },")],
      [t("  "), t("examples", "prop"), t(": [{")],
      [
        t("    "),
        t("name", "prop"),
        t(": "),
        t('"returns remaining seats"', "str"),
        t(","),
      ],
      [
        t("    "),
        t("actor", "prop"),
        t(": { "),
        t("id", "prop"),
        t(": "),
        t('"usr_7"', "str"),
        t(", "),
        t("role", "prop"),
        t(": "),
        t('"member"', "str"),
        t(" },"),
      ],
      [
        t("    "),
        t("input", "prop"),
        t(": { "),
        t("venueId", "prop"),
        t(": "),
        t('"ven_1"', "str"),
        t(" },"),
      ],
      [
        t("    "),
        t("given", "prop"),
        t(": { "),
        t("venues", "prop"),
        t(": { "),
        t("findSummary", "prop"),
        t(": () => ({ "),
        t("seatsLeft", "prop"),
        t(": "),
        t("42", "type"),
        t(" }) } },"),
      ],
      [
        t("    "),
        t("expect", "prop"),
        t(": { "),
        t("ok", "prop"),
        t(": "),
        t("true", "kw"),
        t(", "),
        t("output", "prop"),
        t(": { "),
        t("seatsLeft", "prop"),
        t(": "),
        t("42", "type"),
        t(" } },"),
      ],
      [t("  }],")],
      [t("});")],
    ],
  },
  {
    id: "guard",
    filename: "canReserve.guard.ts",
    path: "src/contexts/ticketing/guards/canReserve.guard.ts",
    layer: "Access Guard",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("guard", "fn"),
        t(", "),
        t("t", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Venues", "type"),
        t(", "),
        t("roles", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../ports/venues.port"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("canReserve", "fn"),
        t(" = "),
        t("guard", "fn"),
        t("({"),
      ],
      [
        t("  "),
        t("roles", "prop"),
        t(": "),
        t("roles", "prop"),
        t("."),
        t("any", "fn"),
        t("("),
        t('"member"', "str"),
        t(", "),
        t('"staff"', "str"),
        t("),"),
      ],
      [
        t("  "),
        t("input", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("object", "fn"),
        t("({ "),
        t("venueId", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("id", "fn"),
        t("("),
        t('"venue"', "str"),
        t(") }),"),
      ],
      [
        t("  "),
        t("uses", "prop"),
        t(": { "),
        t("venues", "prop"),
        t(": "),
        t("Venues", "type"),
        t("."),
        t("pick", "fn"),
        t("("),
        t('"get"', "str"),
        t(") },"),
      ],
      [
        t("  "),
        t("check", "prop"),
        t(": "),
        t("async", "kw"),
        t(" ({ input, actor, uses, deny }) => {"),
      ],
      [
        t("    "),
        t("const", "kw"),
        t(" venue = "),
        t("await", "kw"),
        t(" uses.venues."),
        t("get", "fn"),
        t("(input.venueId);"),
      ],
      [
        t("    "),
        t("if", "kw"),
        t(" (!venue) "),
        t("return", "kw"),
        t(" "),
        t("deny", "fn"),
        t("."),
        t("notFound", "fn"),
        t("();"),
      ],
      [
        t("    "),
        t("if", "kw"),
        t(" (venue.state.membersOnly && actor.role === "),
        t('"guest"', "str"),
        t(") {"),
      ],
      [
        t("      "),
        t("return", "kw"),
        t(" "),
        t("deny", "fn"),
        t("."),
        t("forbidden", "fn"),
        t("();"),
      ],
      [t("    }")],
      [t("    "), t("return", "kw"), t(" venue;")],
      [t("  },")],
      [t("});")],
    ],
  },
  {
    id: "domain",
    filename: "venue.aggregate.ts",
    path: "src/contexts/ticketing/domain/venue.aggregate.ts",
    layer: "Pure Domain",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("aggregate", "fn"),
        t(", "),
        t("t", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("SeatReserved", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../events"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("Venue", "type"),
        t(" = "),
        t("aggregate", "fn"),
        t("("),
        t('"Venue"', "str"),
        t(", {"),
      ],
      [
        t("  "),
        t("schema", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("object", "fn"),
        t("({"),
      ],
      [
        t("    "),
        t("id", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("id", "fn"),
        t("("),
        t('"venue"', "str"),
        t("),"),
      ],
      [
        t("    "),
        t("seatsLeft", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("int", "fn"),
        t("(),"),
      ],
      [
        t("    "),
        t("membersOnly", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("boolean", "fn"),
        t("(),"),
      ],
      [t("  }),")],
      [t("  "), t("actions", "prop"), t(": {")],
      [
        t("    "),
        t("reserve", "fn"),
        t("(venue, seat: "),
        t("string", "type"),
        t(", memberId: "),
        t("string", "type"),
        t(") {"),
      ],
      [
        t("      "),
        t("if", "kw"),
        t(" (venue.state.seatsLeft <= "),
        t("0", "type"),
        t(") "),
        t("return", "kw"),
        t(" "),
        t("Venue", "type"),
        t("."),
        t("fail", "fn"),
        t("("),
        t('"sold_out"', "str"),
        t(");"),
      ],
      [
        t("      "),
        t("return", "kw"),
        t(" "),
        t("Venue", "type"),
        t("."),
        t("emit", "fn"),
        t("("),
      ],
      [
        t("        { ...venue, "),
        t("state", "prop"),
        t(": { ...venue.state, "),
        t("seatsLeft", "prop"),
        t(": venue.state.seatsLeft - "),
        t("1", "type"),
        t(" } },"),
      ],
      [
        t("        "),
        t("SeatReserved", "type"),
        t("({ "),
        t("venueId", "prop"),
        t(": venue.state.id, seat, memberId }),"),
      ],
      [t("      );")],
      [t("    },")],
      [t("  },")],
      [t("});")],
    ],
  },
  {
    id: "port",
    filename: "venues.port.ts",
    path: "src/contexts/ticketing/ports/venues.port.ts",
    layer: "Ports & Roles",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("defineRoles", "fn"),
        t(", "),
        t("readPort", "fn"),
        t(", "),
        t("repository", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Venue", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../domain/venue.aggregate"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("roles", "prop"),
        t(" = "),
        t("defineRoles", "fn"),
        t("("),
        t('"member"', "str"),
        t(", "),
        t('"staff"', "str"),
        t(");"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("Venues", "type"),
        t(" = "),
        t("repository", "fn"),
        t("("),
        t("Venue", "type"),
        t(");"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("VenueRead", "type"),
        t(" = "),
        t("readPort", "fn"),
        t("("),
        t('"VenueRead"', "str"),
        t(")."),
        t("methods", "fn"),
        t("<{"),
      ],
      [
        t("  "),
        t("findSummary", "fn"),
        t("(venueId: "),
        t("string", "type"),
        t("): "),
        t("Promise", "type"),
        t("<{ "),
        t("seatsLeft", "prop"),
        t(": "),
        t("number", "type"),
        t(" } | "),
        t("null", "kw"),
        t(">;"),
      ],
      [t("}>();")],
    ],
  },
  {
    id: "events",
    filename: "events.ts",
    path: "src/contexts/ticketing/events.ts",
    layer: "Context Contract",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("event", "fn"),
        t(", "),
        t("t", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("SeatReserved", "type"),
        t(" = "),
        t("event", "fn"),
        t("("),
        t('"SeatReserved"', "str"),
        t(", {"),
      ],
      [
        t("  "),
        t("venueId", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("id", "fn"),
        t("("),
        t('"venue"', "str"),
        t("),"),
      ],
      [
        t("  "),
        t("seat", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("string", "fn"),
        t("(),"),
      ],
      [
        t("  "),
        t("memberId", "prop"),
        t(": "),
        t("t", "fn"),
        t("."),
        t("string", "fn"),
        t("(),"),
      ],
      [t("});")],
    ],
  },
  {
    id: "policy",
    filename: "sendPass.policy.ts",
    path: "src/contexts/notifications/policies/sendPass.policy.ts",
    layer: "Post-Commit Policy",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("policy", "fn"),
        t(", "),
        t("port", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("SeatReserved", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../../ticketing/events"', "str"),
        t(";"),
      ],
      [],
      [
        t("const", "kw"),
        t(" "),
        t("Mailer", "type"),
        t(" = "),
        t("port", "fn"),
        t("("),
        t('"Mailer"', "str"),
        t(")."),
        t("methods", "fn"),
        t("<{"),
      ],
      [
        t("  "),
        t("sendPass", "fn"),
        t("(memberId: "),
        t("string", "type"),
        t(", seat: "),
        t("string", "type"),
        t("): "),
        t("Promise", "type"),
        t("<"),
        t("void", "type"),
        t(">;"),
      ],
      [t("}>();")],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("sendPassOnReserve", "fn"),
        t(" = "),
        t("policy", "fn"),
        t("({"),
      ],
      [
        t("  "),
        t("on", "prop"),
        t(": "),
        t("SeatReserved", "type"),
        t(","),
      ],
      [
        t("  "),
        t("uses", "prop"),
        t(": { "),
        t("mailer", "prop"),
        t(": "),
        t("Mailer", "type"),
        t(" },"),
      ],
      [
        t("  "),
        t("run", "prop"),
        t(": "),
        t("async", "kw"),
        t(" ({ event, uses }) => {"),
      ],
      [
        t("    "),
        t("await", "kw"),
        t(" uses.mailer."),
        t("sendPass", "fn"),
        t("(event.payload.memberId, event.payload.seat);"),
      ],
      [t("  },")],
      [t("});")],
    ],
  },
  {
    id: "pgAdapter",
    filename: "pgVenues.adapter.ts",
    path: "src/contexts/ticketing/adapters/pgVenues.adapter.ts",
    layer: "Adapter",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("adapter", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Venue", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../domain/venue.aggregate"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Venues", "type"),
        t(", "),
        t("VenueRead", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../ports/venues.port"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("db", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../../../infra/postgres"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("pgVenues", "prop"),
        t(" = "),
        t("adapter", "fn"),
        t("("),
        t("Venues", "type"),
        t(", {"),
      ],
      [
        t("  "),
        t("async", "kw"),
        t(" "),
        t("get", "fn"),
        t("(id) {"),
      ],
      [
        t("    "),
        t("const", "kw"),
        t(" row = "),
        t("await", "kw"),
        t(" db."),
        t("findVenue", "fn"),
        t("(id);"),
      ],
      [
        t("    "),
        t("return", "kw"),
        t(" row ? "),
        t("Venue", "type"),
        t("."),
        t("rehydrate", "fn"),
        t("(row.state, row.version) : "),
        t("null", "kw"),
        t(";"),
      ],
      [t("  },")],
      [
        t("  "),
        t("async", "kw"),
        t(" "),
        t("save", "fn"),
        t("(venue, tx, events) {"),
      ],
      [
        t("    "),
        t("const", "kw"),
        t(" updated = "),
        t("await", "kw"),
        t(" db."),
        t("saveVenueVersioned", "fn"),
        t("(venue, tx);"),
      ],
      [
        t("    "),
        t("if", "kw"),
        t(" (!updated) "),
        t("return", "kw"),
        t(" { "),
        t("ok", "prop"),
        t(": "),
        t("false", "kw"),
        t(", "),
        t("error", "prop"),
        t(": "),
        t('"conflict"', "str"),
        t(" };"),
      ],
      [
        t("    "),
        t("await", "kw"),
        t(" db."),
        t("appendOutbox", "fn"),
        t("(events, tx);"),
      ],
      [t("  },")],
      [t("});")],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("pgVenueRead", "prop"),
        t(" = "),
        t("adapter", "fn"),
        t("("),
        t("VenueRead", "type"),
        t(", {"),
      ],
      [
        t("  "),
        t("findSummary", "prop"),
        t(": (id) => db."),
        t("findVenueSummary", "fn"),
        t("(id),"),
      ],
      [t("});")],
    ],
  },
  {
    id: "smtpAdapter",
    filename: "smtpMailer.adapter.ts",
    path: "src/contexts/notifications/adapters/smtpMailer.adapter.ts",
    layer: "Adapter",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("adapter", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("Mailer", "type"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../policies/sendPass.policy"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("smtp", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"../../../infra/smtp"', "str"),
        t(";"),
      ],
      [],
      [
        t("export const", "kw"),
        t(" "),
        t("smtpMailer", "prop"),
        t(" = "),
        t("adapter", "fn"),
        t("("),
        t("Mailer", "type"),
        t(", {"),
      ],
      [
        t("  "),
        t("async", "kw"),
        t(" "),
        t("sendPass", "fn"),
        t("(memberId, seat) {"),
      ],
      [
        t("    "),
        t("await", "kw"),
        t(" smtp."),
        t("sendMail", "fn"),
        t("({"),
      ],
      [
        t("      "),
        t("to", "prop"),
        t(": memberId,"),
      ],
      [
        t("      "),
        t("subject", "prop"),
        t(": "),
        t("`Seat ${seat} confirmed`", "str"),
        t(","),
      ],
      [t("    });")],
      [t("  },")],
      [t("});")],
    ],
  },
  {
    id: "main",
    filename: "main.ts",
    path: "src/main.ts",
    layer: "Composition Root",
    lines: [
      [
        t("import", "kw"),
        t(" { "),
        t("loadContexts", "fn"),
        t(", "),
        t("serve", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"@fuchsiajs/core"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("pgVenues", "prop"),
        t(", "),
        t("pgVenueRead", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"./contexts/ticketing/adapters/pgVenues.adapter"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("smtpMailer", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"./contexts/notifications/adapters/smtpMailer.adapter"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("pgTx", "prop"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"./infra/postgres"', "str"),
        t(";"),
      ],
      [
        t("import", "kw"),
        t(" { "),
        t("verifySession", "fn"),
        t(" } "),
        t("from", "kw"),
        t(" "),
        t('"./infra/auth"', "str"),
        t(";"),
      ],
      [],
      [
        t("const", "kw"),
        t(" contexts = "),
        t("await", "kw"),
        t(" "),
        t("loadContexts", "fn"),
        t("("),
        t('"./src/contexts"', "str"),
        t(");"),
      ],
      [],
      [
        t("await", "kw"),
        t(" "),
        t("serve", "fn"),
        t("({"),
      ],
      [t("  "), t("contexts", "prop"), t(",")],
      [
        t("  "),
        t("port", "prop"),
        t(": "),
        t("3000", "type"),
        t(","),
      ],
      [
        t("  "),
        t("auth", "prop"),
        t(": { "),
        t("resolveActor", "prop"),
        t(": verifySession },"),
      ],
      [
        t("  "),
        t("transaction", "prop"),
        t(": pgTx,"),
      ],
      [
        t("  "),
        t("adapters", "prop"),
        t(": [pgVenues, pgVenueRead, smtpMailer],"),
      ],
      [t("});")],
    ],
  },
];

export function HeroEditor() {
  const [activeId, setActiveId] = useState<string>(TABS[0].id);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const activeTab = TABS.find((tab) => tab.id === activeId) ?? TABS[0];

  const toggleFolder = (folderId: string) => {
    setCollapsed((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const renderTree = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map((node) => {
      if (node.kind === "folder") {
        const isCollapsed = Boolean(collapsed[node.id]);
        return (
          <React.Fragment key={node.id}>
            <li style={{ paddingLeft: `${depth * 12 + 8}px` }}>
              <button
                type="button"
                aria-expanded={!isCollapsed}
                className="fuchsia-hero-tree-folder-btn"
                onClick={() => toggleFolder(node.id)}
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

      const isActive = node.tabId === activeTab.id;
      return (
        <li key={node.id} style={{ paddingLeft: `${depth * 12 + 8}px` }}>
          <button
            type="button"
            className={`fuchsia-hero-tree-btn${isActive ? " is-active" : ""}`}
            onClick={() => setActiveId(node.tabId)}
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
          <div className="fuchsia-hero-editor-path">{activeTab.path}</div>
          <div className="fuchsia-hero-editor-status">
            <span className="fuchsia-hero-editor-status-dot" />
            {activeTab.layer}
          </div>
        </div>
        <div className="fuchsia-hero-editor-body">
          <aside className="fuchsia-hero-sidebar" aria-label="Project structure">
            <div className="fuchsia-hero-sidebar-title">Explorer</div>
            <ul className="fuchsia-hero-tree">{renderTree(FILE_TREE, 0)}</ul>
          </aside>
          <pre className="fuchsia-hero-editor-code">
            <code>
              {activeTab.lines.map((tokens, index) => (
                <div key={index} className="fuchsia-hero-editor-line">
                  <span className="fuchsia-hero-editor-linenum">
                    {index + 1}
                  </span>
                  <span className="fuchsia-hero-editor-linetext">
                    {tokens.length === 0
                      ? " "
                      : tokens.map((tok, i) => (
                          <span key={i} className={`fuchsia-tok-${tok.type}`}>
                            {tok.text}
                          </span>
                        ))}
                  </span>
                </div>
              ))}
            </code>
          </pre>
        </div>
        <div className="fuchsia-hero-editor-footer">
          <span className="fuchsia-hero-editor-cmd">$ fuchsia check</span>
          <span className="fuchsia-hero-editor-check-ok">
            0 diagnostics · 49/49 examples passed
          </span>
        </div>
      </div>
    </div>
  );
}
