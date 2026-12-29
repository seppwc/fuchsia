import React from "react";
import { CodeLine } from "../hero-editor";
import styles from "./check-result.module.css";

export interface Mistake {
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

/** Code with a mistake in it, and what `fuchsia check` prints about it. */
export function CheckResult({ mistake }: { mistake: Mistake }) {
  return (
    <div className={styles.result}>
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
  );
}
