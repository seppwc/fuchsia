import React from "react";
import { CUBE_CELLS, CubeShade, SPLIT_VIEW_BOX } from "../logo";
import styles from "./headline-mark.module.css";

const SHADE_ID = "fuchsia-loose-cells-shade";
const LAST_ROW = 6;

/** The cells of the cube as separate pieces, which fall off it or fly back into place. */
export function LooseCells({ motion }: { motion: "falling" | "returning" }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={SPLIT_VIEW_BOX}
      className={`${styles.looseCells} ${styles[motion]}`}
      aria-hidden="true"
    >
      <defs>
        <CubeShade id={SHADE_ID} />
      </defs>
      {CUBE_CELLS.map(({ fill, column, row, outline }, index) => (
        <g key={outline} style={flightStyle(column, row, index)}>
          <path fill={fill} stroke={fill} strokeWidth=".8" strokeLinejoin="round" d={outline} />
          <path fill={`url(#${SHADE_ID})`} d={outline} />
        </g>
      ))}
    </svg>
  );
}

/**
 * Cells drift to their own side of the cube. The lowest falls first and lands
 * first. The index makes neighbours differ, so that they do not move as one.
 */
function flightStyle(column: number, row: number, index: number): React.CSSProperties {
  const unevenness = (index % 3) - 1;
  const spinDirection = index % 2 === 0 ? 1 : -1;
  const delay = (LAST_ROW - row) * 60 + (index % 3) * 45;

  return {
    "--drift": `${column * 55 + unevenness * 35}px`,
    "--spin": `${spinDirection * (180 + index * 20)}deg`,
    "--flight-delay": `${delay}ms`,
  } as React.CSSProperties;
}
