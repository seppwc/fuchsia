import React, { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import screenshot from "../../../examples/support-desk/screenshot.png";
import { HeroEditor } from "./hero-editor";
import { FuchsiaCubeMark } from "./logo";
import styles from "./landing.module.css";
import { MistakeChecker } from "./mistake-checker";

const REPOSITORY_URL = "https://github.com/seppwc/fuchsia";

const RUN_EXAMPLE = `git clone ${REPOSITORY_URL}.git
cd fuchsia
pnpm install
pnpm --filter "support-desk^..." build
cd examples/support-desk
pnpm dev`;

interface Feature {
  title: string;
  description: string;
  from: string;
  to: string;
}

const FEATURES: readonly Feature[] = [
  {
    title: "A file is an endpoint",
    description: "Add a file and it is served. There is no route table to keep in step.",
    from: "tickets/operations/close-ticket.op.ts",
    to: "POST /rpc/tickets.closeTicket",
  },
  {
    title: "Examples are the tests",
    description:
      "Each operation lists example inputs and results. They run in memory, without a server or a database.",
    from: "fuchsia check",
    to: "Check passed: 33/33 examples passed",
  },
  {
    title: "Modules react to events",
    description:
      "One module announces what happened, and others respond. Neither needs to know how the other works.",
    from: "emit(TicketOpened.create({ ... }))",
    to: "policy({ on: TicketOpened, ... })",
  },
];

const MCP_CONFIG = `{
  "mcpServers": {
    "fuchsia": {
      "command": "npx",
      "args": ["fuchsia", "mcp"]
    }
  }
}`;

interface AgentTool {
  name: string;
  description: string;
}

const AGENT_TOOLS: readonly AgentTool[] = [
  {
    name: "fuchsia_check",
    description: "Finds what is wrong, and suggests a fix for each broken rule.",
  },
  {
    name: "fuchsia_schema",
    description: "Lists every operation with its input, output, and errors.",
  },
  {
    name: "fuchsia_new",
    description: "Creates files in the right folder.",
  },
  {
    name: "fuchsia_guide",
    description: "Explains where code goes and how to add a feature.",
  },
];

/** The cube in the headline. A click plays its animation again. */
function HeadlineMark() {
  const [replayCount, setReplayCount] = useState(0);
  const className =
    replayCount === 0 ? styles.headlineMark : `${styles.headlineMark} ${styles.replayedMark}`;

  return (
    <span
      className={styles.replayTrigger}
      onClick={() => setReplayCount((previousCount) => previousCount + 1)}
    >
      {/* A new key mounts a new cube, which starts its CSS animations from the beginning. */}
      <FuchsiaCubeMark
        key={replayCount}
        gradientId="fuchsia-headline-shade"
        className={className}
        outlined
        splitTop
      />
    </span>
  );
}

export function Landing() {
  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <h1>
          Check{" "}
          <span className={styles.markedWord}>
            your
            <HeadlineMark />
          </span>{" "}
          <span className={styles.headlineHighlight}>architecture</span> like you check your types
        </h1>
        <p className={styles.lead}>
          FuchsiaJS is a Node.js framework for TypeScript backends. Business rules, database code,
          and access control each have their own place, and one command tells you when something is
          in the wrong one.
        </p>
        <div className={styles.actions}>
          <Link href="/docs" className={styles.primary}>
            Read the docs
          </Link>
          <a href="#try-it" className={styles.secondary}>
            Try the example
          </a>
        </div>
      </header>

      <section aria-label="What fuchsia check catches">
        <MistakeChecker />
        <p className={styles.caption}>
          Pick a mistake to see what the check says. These are{" "}
          <Link href="/docs/why-fuchsia">some of the rules</Link> it enforces.
        </p>
      </section>

      <section className={styles.section}>
        <h2>Every feature has the same shape</h2>
        <p className={styles.lead}>
          Open the files to follow one seat reservation, from the rule that limits it to the email
          that confirms it.
        </p>
        <p className={styles.caption}>
          New to domains, ports, and adapters?{" "}
          <Link href="/docs/core-concepts">Core Concepts</Link> explains them in plain words.
        </p>
        <HeroEditor />
      </section>

      <section className={styles.section}>
        <h2>Less to set up, less to keep in step</h2>
        <dl className={styles.features}>
          {FEATURES.map(({ title, description, from, to }) => (
            <div key={title} className={styles.feature}>
              <dt>{title}</dt>
              <dd>{description}</dd>
              <dd className={styles.mapping}>
                <code>{from}</code>
                <span aria-label="becomes">→</span>
                <code>{to}</code>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={`${styles.section} ${styles.example}`}>
        <div className={styles.exampleText}>
          <h2>Your coding agent can check its own work</h2>
          <p>
            FuchsiaJS has a built-in MCP server. Your agent sees which rule it broke, on which line,
            and how to fix it, so it can correct itself before you review the code.
          </p>
          <pre className={styles.commands} tabIndex={0}>
            <code>{MCP_CONFIG}</code>
          </pre>
          <p>
            Add this to your agent&apos;s configuration, or{" "}
            <Link href="/docs/coding-agents">read how to connect one</Link>.
          </p>
        </div>
        <dl className={styles.tools}>
          {AGENT_TOOLS.map(({ name, description }) => (
            <div key={name}>
              <dt>
                <code>{name}</code>
              </dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="try-it" className={`${styles.section} ${styles.example}`}>
        <div className={styles.exampleText}>
          <h2>Try a finished app</h2>
          <p>
            The support desk has sign-in, two roles, pages, and a SQLite database. FuchsiaJS is not
            on npm yet, so run it from a copy of the repository. You need Node.js 22.18 or later,
            and pnpm.
          </p>
          <pre className={styles.commands} tabIndex={0}>
            <code>{RUN_EXAMPLE}</code>
          </pre>
          <p>
            Then open <code>http://127.0.0.1:3000/accounts/sign-in</code>, or{" "}
            <Link href="/docs/tutorials/support-desk">read how to build one</Link>.
          </p>
        </div>
        <Image
          src={screenshot}
          alt="The support desk example: a conversation between a customer and a support agent"
          className={styles.screenshot}
        />
      </section>
    </main>
  );
}
