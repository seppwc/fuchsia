import React from "react";
import { CUBE_CELLS, CubeShade, SPLIT_VIEW_BOX, ShadedCell, TOP_CELL_INDEX } from "../logo";
import { crookedCellStyle } from "./crooked-cell";
import styles from "./headline-mark.module.css";

const SHADE_ID = "fuchsia-loose-cells-shade";
const UNDERSIDE_COLOR = "#FFC2F5";
const LAST_ROW = 6;
const ROW_DELAY_MS = 90;

/** Half the size of a cell, and the lowest point of the top cell, in units of the drawing. */
const HALF_CELL_WIDTH = 34.0625;
const HALF_CELL_HEIGHT = 18.75;
const CUBE_AXIS = 90.125;
const TOP_CELL_BOTTOM = 49.5;

/**
 * The cells of the cube as separate pieces, which fly back into place, or snap
 * along with the cube once more and then peel off it.
 */
export function LooseCells({
  motion,
  crookedCells,
}: {
  motion: "falling" | "returning";
  /** The indexes of the cells that were out of place before they moved. */
  crookedCells: readonly number[];
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={SPLIT_VIEW_BOX}
      className={`${styles.looseCells} ${styles[motion]} ${
        motion === "falling" ? styles.snapping : ""
      }`}
      aria-hidden="true"
    >
      <defs>
        <CubeShade id={SHADE_ID} />
      </defs>
      {/* Reversed, so that the upper cells are drawn last and fold over the lower ones. */}
      {CUBE_CELLS.map((cell, index) => {
        const { column, row, outline } = cell;
        const isCrooked = crookedCells.includes(index);
        // The motion happens around the lower corner of the cell, on which it folds.
        const hingeX = CUBE_AXIS + column * HALF_CELL_WIDTH;
        const hingeY = TOP_CELL_BOTTOM + row * HALF_CELL_HEIGHT;

        return (
          <g
            key={outline}
            className={index === TOP_CELL_INDEX ? "fuchsia-cube-top-piece" : undefined}
          >
            <g
              transform={`translate(${hingeX} ${hingeY})`}
              style={flightStyle(column, row, index)}
            >
              <g className={styles.drop}>
                <g className={styles.peel}>
                  <g transform={`translate(${-hingeX} ${-hingeY})`}>
                    <g
                      className={isCrooked ? styles.crooked : undefined}
                      style={isCrooked ? crookedCellStyle(index) : undefined}
                    >
                      <ShadedCell cell={cell} shadeId={SHADE_ID} />
                      <path className={styles.underside} fill={UNDERSIDE_COLOR} d={outline} />
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        );
      }).reverse()}
    </svg>
  );
}

/**
 * Cells drift to their own side of the cube. They peel off from the top down,
 * and return from the bottom up. The index makes neighbours differ, so that they
 * do not move as one.
 */
function flightStyle(column: number, row: number, index: number): React.CSSProperties {
  const unevenness = (index % 3) - 1;
  const direction = index % 2 === 0 ? 1 : -1;
  const neighbourDelay = (index % 3) * 20;

  return {
    "--drift": `${column * 55 + unevenness * 35}px`,
    "--spin": `${direction * (90 + index * 12)}deg`,
    "--curl": `${direction * 14}deg`,
    "--fall-delay": `${row * ROW_DELAY_MS + neighbourDelay}ms`,
    "--return-delay": `${(LAST_ROW - row) * ROW_DELAY_MS + neighbourDelay}ms`,
  } as React.CSSProperties;
}
