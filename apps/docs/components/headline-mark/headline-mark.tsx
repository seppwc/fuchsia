import React, { useState } from "react";
import { CUBE_CELLS, FuchsiaCubeMark } from "../logo";
import { crookedCellStyle } from "./crooked-cell";
import { UNTOUCHED_CUBE, clickCube, loosensCell } from "./cube-clicks";
import styles from "./headline-mark.module.css";
import { LooseCells } from "./loose-cells";

const GRADIENT_ID = "fuchsia-headline-shade";

/**
 * The cube in the headline. A click plays its animation again. Many clicks knock
 * its cells crooked one by one, until a last snap makes them all fall off. One
 * more click brings them back.
 */
export function HeadlineMark() {
  const [cube, setCube] = useState(UNTOUCHED_CUBE);

  function handleClick(event: React.MouseEvent<HTMLElement>) {
    // Someone who clicks fast would otherwise cut the fall short.
    if (cube.stage !== "whole" && isMoving(event.currentTarget)) {
      return;
    }
    setCube(clickCube(cube, CUBE_CELLS.length, Math.random()));
  }

  const newlyLooseCell = loosensCell(cube.clickCount) ? cube.looseCells.at(-1) : undefined;

  return (
    // A new key mounts new drawings, which start their CSS animations from the beginning.
    <span className={styles.trigger} onClick={handleClick}>
      <React.Fragment key={`${cube.stage}-${cube.clickCount}`}>
        {cube.stage === "whole" ? (
          <FuchsiaCubeMark
            gradientId={GRADIENT_ID}
            className={`${styles.mark} ${styles.snapping} ${
              cube.clickCount === 0 ? styles.firstSnap : ""
            }`}
            outlined
            splitTop
            displacedCells={cube.looseCells.map((index) => ({
              index,
              className: `${styles.crooked} ${index === newlyLooseCell ? styles.knockedLoose : ""}`,
              style: crookedCellStyle(index),
            }))}
          />
        ) : (
          <>
            <FuchsiaCubeMark
              gradientId={GRADIENT_ID}
              className={`${styles.mark} ${cube.stage === "collapsed" ? styles.snapping : ""}`}
              outlined
              hollow
              splitTop
            />
            <LooseCells
              motion={cube.stage === "collapsed" ? "falling" : "returning"}
              crookedCells={cube.looseCells}
            />
          </>
        )}
      </React.Fragment>
    </span>
  );
}

function isMoving(element: HTMLElement): boolean {
  return element
    .getAnimations({ subtree: true })
    .some((animation) => animation.playState === "running");
}
