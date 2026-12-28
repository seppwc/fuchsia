import type React from "react";

/** How far a loose cell sits from its place. The index makes the cells differ. */
export function crookedCellStyle(index: number): React.CSSProperties {
  const direction = index % 2 === 0 ? 1 : -1;

  return {
    "--tilt": `${direction * (13 + (index % 3) * 4)}deg`,
    "--shift-x": `${direction * 3}px`,
    "--shift-y": `${3 + (index % 3)}px`,
  } as React.CSSProperties;
}
