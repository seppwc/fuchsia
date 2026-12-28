import React, { useState } from "react";
import { CodeLine } from "./hero-editor";
import styles from "./landing.module.css";

interface Mistake {
  label: string;
  file: string;
  firstLine: number;
  /** The position that `fuchsia check` reports. */
  line: number;
  column: number;
  source: string;
  rule: string;
  message: string;
  fix: string;
}

/** What the architecture rules of `fuchsia check` report for each mistake, made in examples/support-desk. */
const MISTAKES: readonly Mistake[] = [
  {
    label: "Query the database from an endpoint",
    file: "src/contexts/tickets/operations/close-ticket.op.ts",
    firstLine: 1,
    line: 2,
    column: 1,
    source: `import { command, t, type Id } from "fuchsiajs";
import { database } from "../../../database/sqlite.ts";
import { roles } from "../../../access/roles.ts";
import { Ticket } from "../domain/ticket.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";`,
    rule: "context-boundary",
    message:
      'Layer "operations" in context "tickets" cannot import a project file outside the context layout; only adapters may.',
    fix: "Move the file into a layer of this context, or put it behind a port and import it from the adapter.",
  },
  {
    label: "Read the clock inside a business rule",
    file: "src/contexts/tickets/domain/ticket.ts",
    firstLine: 39,
    line: 43,
    column: 66,
    source: `    },
    reply({ state, fail, emit }, message: Message) {
      if (state.status === "closed") return fail.ticketClosed();
      if (message.body.trim() === "") return fail.emptyMessage();
      const messages = [...state.messages, { ...message, sentAt: new Date() }];`,
    rule: "no-domain-io",
    message: "Domain modules must not use new Date().",
    fix: "Pass the current time as a parameter from the operation or a clock port.",
  },
  {
    label: "Reach into another module",
    file: "src/contexts/notifications/subscribers/alert-agents.subscriber.ts",
    firstLine: 1,
    line: 2,
    column: 1,
    source: `import { subscriber } from "fuchsiajs";
import { TicketOpened } from "../../tickets/domain/ticket-events.ts";
import { Notifier } from "../ports/notifier.ts";

export const alertAgents = subscriber({
  on: TicketOpened,`,
    rule: "context-boundary",
    message:
      'Cross-context import from "notifications/subscribers" to "tickets/domain" is forbidden; only subscribers and sagas may import another context\'s events.ts.',
    fix: 'Import only "tickets/events" from a subscriber file, or duplicate needed read models locally.',
  },
  {
    label: "Forget who may call an endpoint",
    file: "src/contexts/accounts/operations/sign-out.op.ts",
    firstLine: 1,
    line: 3,
    column: 32,
    source: `import { command, t } from "fuchsiajs";

export const signOut = command({
  input: t.object({}),
  output: t.object({}),
  errors: {},`,
    rule: "operation-rules",
    message: "command() is missing the required 'access' property.",
    fix: `Add 'access: roles.any("<role>")', a guard(), or 'access: "public"' if anyone may call it.`,
  },
];

/** Lets the reader pick a mistake and see what `fuchsia check` says about it. */
export function MistakeChecker() {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const mistake = MISTAKES[selectedIndex];

  return (
    <div className={styles.checker}>
      <div className={styles.mistakes} role="group" aria-label="Choose a mistake">
        {MISTAKES.map(({ label }, index) => (
          <button
            key={label}
            type="button"
            aria-pressed={index === selectedIndex}
            className={styles.mistake}
            onClick={() => setSelectedIndex(index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className={styles.result} aria-live="polite">
        <div className={styles.file}>{mistake.file}</div>
        <pre className={styles.code} tabIndex={0}>
          <code>
            {mistake.source.split("\n").map((line, index) => {
              const lineNumber = mistake.firstLine + index;
              return (
                <CodeLine
                  key={lineNumber}
                  source={line}
                  lineNumber={lineNumber}
                  className={lineNumber === mistake.line ? styles.wrongLine : ""}
                />
              );
            })}
          </code>
        </pre>
        <div className={styles.output}>
          <p className={styles.prompt}>$ fuchsia check</p>
          <p>
            {mistake.file}:{mistake.line}:{mistake.column}{" "}
            <strong className={styles.rule}>[{mistake.rule}]</strong> {mistake.message}
          </p>
          <p className={styles.fix}>fix: {mistake.fix}</p>
        </div>
      </div>
    </div>
  );
}
