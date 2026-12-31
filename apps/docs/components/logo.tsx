import React from "react";

interface LogoProps {
  className?: string;
  style?: React.CSSProperties;
}

export function Logo({ className, style }: LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ minWidth: "160px", height: "40px", ...style }}
      viewBox="6 -4 573 182"
      role="img"
      aria-labelledby="onacea-logo-title onacea-logo-desc"
    >
      <title id="onacea-logo-title">Onacea</title>
      <desc id="onacea-logo-desc">
        A faceted fuchsia cube inside a white hexagon, next to the wordmark
        Onacea.
      </desc>
      <defs>
        <linearGradient
          id="onacea-shade"
          x1="0"
          y1="12"
          x2="0"
          y2="162"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#6B0A55" stopOpacity=".3" />
        </linearGradient>
        <path
          id="onacea-word"
          d="M275.84 86Q275.84 93.81 273.37 100.38Q270.9 106.94 266.38 111.79Q261.86 116.65 255.71 119.33Q249.55 122 242.21 122Q234.88 122 228.74 119.33Q222.6 116.65 218.08 111.79Q213.56 106.94 211.09 100.38Q208.62 93.81 208.62 86Q208.62 78.19 211.09 71.62Q213.56 65.06 218.08 60.21Q222.6 55.35 228.74 52.67Q234.88 50 242.21 50Q249.55 50 255.71 52.67Q261.86 55.35 266.38 60.21Q270.9 65.06 273.37 71.62Q275.84 78.19 275.84 86ZM268.34 86Q268.34 77.49 264.98 70.94Q261.62 64.4 255.77 60.7Q249.91 57 242.21 57Q234.57 57 228.69 60.7Q222.8 64.4 219.46 70.92Q216.12 77.45 216.12 86Q216.12 94.51 219.46 101.06Q222.8 107.6 228.69 111.3Q234.57 115 242.21 115Q249.91 115 255.77 111.3Q261.62 107.6 264.98 101.06Q268.34 94.51 268.34 86ZM314.04 68.38Q320.75 68.38 324.66 71.1Q328.57 73.82 330.27 78.44Q331.98 83.06 331.98 88.74V117.46Q331.98 118.94 330.96 119.97Q329.95 121 328.48 121Q326.94 121 325.96 119.97Q324.98 118.94 324.98 117.46V88.99Q324.98 85.06 323.75 81.88Q322.52 78.7 319.73 76.79Q316.94 74.88 312.21 74.88Q307.96 74.88 304.31 76.79Q300.65 78.7 298.39 81.88Q296.12 85.06 296.12 88.99V117.46Q296.12 118.94 295.11 119.97Q294.1 121 292.62 121Q291.09 121 290.11 119.97Q289.12 118.94 289.12 117.46V73.29Q289.12 71.81 290.14 70.78Q291.15 69.75 292.62 69.75Q294.16 69.75 295.14 70.78Q296.12 71.81 296.12 73.29V81.03L294 83.91Q294.34 81.03 296.16 78.23Q297.99 75.44 300.79 73.21Q303.59 70.97 307.02 69.67Q310.45 68.38 314.04 68.38ZM390.46 69.38Q392 69.38 392.98 70.39Q393.96 71.4 393.96 72.91V117.46Q393.96 118.94 392.95 119.97Q391.94 121 390.46 121Q388.93 121 387.94 119.97Q386.96 118.94 386.96 117.46V106.75L388.79 106.28Q388.79 108.76 387.26 111.52Q385.74 114.28 383.09 116.64Q380.44 119 376.84 120.5Q373.25 122 369.08 122Q362.3 122 356.92 118.48Q351.54 114.96 348.44 108.87Q345.35 102.78 345.35 95.05Q345.35 87.22 348.48 81.22Q351.6 75.22 356.94 71.8Q362.29 68.38 368.93 68.38Q373.23 68.38 376.95 69.83Q380.68 71.29 383.45 73.79Q386.23 76.29 387.77 79.4Q389.31 82.51 389.31 85.79L386.96 84.71V72.91Q386.96 71.44 387.94 70.41Q388.93 69.38 390.46 69.38ZM369.76 115.5Q374.91 115.5 378.9 112.83Q382.89 110.16 385.14 105.52Q387.4 100.88 387.4 95.05Q387.4 89.38 385.14 84.79Q382.89 80.21 378.9 77.54Q374.91 74.88 369.76 74.88Q364.71 74.88 360.73 77.48Q356.74 80.09 354.45 84.64Q352.16 89.19 352.16 95.05Q352.16 100.88 354.42 105.52Q356.68 110.16 360.66 112.83Q364.65 115.5 369.76 115.5ZM432.96 68.38Q437.91 68.38 441.98 69.45Q446.04 70.53 448.45 72.36Q450.86 74.2 450.86 76.45Q450.86 77.64 450.07 78.7Q449.28 79.76 447.91 79.76Q446.62 79.76 445.83 79.22Q445.03 78.67 444.29 77.88Q443.55 77.09 442.2 76.42Q440.95 75.76 438.59 75.32Q436.23 74.88 433.54 74.88Q428 74.88 423.67 77.58Q419.34 80.28 416.84 84.84Q414.35 89.4 414.35 95.17Q414.35 100.97 416.74 105.57Q419.12 110.16 423.39 112.83Q427.65 115.5 433.28 115.5Q437.03 115.5 439.17 114.86Q441.31 114.21 442.83 113.36Q444.66 112.31 445.58 111.29Q446.49 110.26 448 110.26Q449.48 110.26 450.28 111.19Q451.09 112.12 451.09 113.53Q451.09 115.21 448.66 117.2Q446.24 119.19 442.06 120.59Q437.89 122 432.53 122Q425 122 419.33 118.47Q413.65 114.95 410.5 108.87Q407.35 102.79 407.35 95.17Q407.35 87.72 410.58 81.66Q413.8 75.6 419.56 71.99Q425.33 68.38 432.96 68.38ZM486.54 122Q478.66 122 472.73 118.67Q466.79 115.34 463.47 109.39Q460.15 103.45 460.15 95.62Q460.15 87 463.55 80.93Q466.95 74.86 472.38 71.62Q477.81 68.38 483.91 68.38Q488.45 68.38 492.66 70.01Q496.86 71.64 500.14 74.79Q503.43 77.94 505.41 82.39Q507.4 86.85 507.53 92.56Q507.49 93.96 506.44 94.93Q505.39 95.9 503.99 95.9H464.16L462.66 89.78H501.61L500.16 91.09V88.95Q499.78 84.55 497.3 81.44Q494.83 78.32 491.29 76.66Q487.76 75 483.91 75Q480.91 75 477.88 76.14Q474.84 77.29 472.38 79.72Q469.91 82.15 468.41 85.97Q466.9 89.8 466.9 95.14Q466.9 100.97 469.28 105.57Q471.65 110.16 476.01 112.83Q480.38 115.5 486.31 115.5Q489.83 115.5 492.53 114.56Q495.23 113.61 497.23 112.11Q499.24 110.6 500.59 109Q501.76 108.1 502.93 108.1Q504.19 108.1 505.04 109.01Q505.9 109.91 505.9 111.1Q505.9 112.55 504.6 113.69Q501.69 117.01 496.89 119.51Q492.1 122 486.54 122ZM563.16 69.38Q564.7 69.38 565.68 70.39Q566.66 71.4 566.66 72.91V117.46Q566.66 118.94 565.65 119.97Q564.64 121 563.16 121Q561.63 121 560.64 119.97Q559.66 118.94 559.66 117.46V106.75L561.49 106.28Q561.49 108.76 559.96 111.52Q558.44 114.28 555.79 116.64Q553.14 119 549.54 120.5Q545.95 122 541.78 122Q535 122 529.62 118.48Q524.24 114.96 521.14 108.87Q518.05 102.78 518.05 95.05Q518.05 87.22 521.18 81.22Q524.3 75.22 529.64 71.8Q534.99 68.38 541.63 68.38Q545.93 68.38 549.65 69.83Q553.38 71.29 556.15 73.79Q558.93 76.29 560.47 79.4Q562.01 82.51 562.01 85.79L559.66 84.71V72.91Q559.66 71.44 560.64 70.41Q561.63 69.38 563.16 69.38ZM542.46 115.5Q547.61 115.5 551.6 112.83Q555.59 110.16 557.84 105.52Q560.1 100.88 560.1 95.05Q560.1 89.38 557.84 84.79Q555.59 80.21 551.6 77.54Q547.61 74.88 542.46 74.88Q537.41 74.88 533.43 77.48Q529.44 80.09 527.15 84.64Q524.86 89.19 524.86 95.05Q524.86 100.88 527.12 105.52Q529.38 110.16 533.36 112.83Q537.35 115.5 542.46 115.5Z"
        />
      </defs>
      <path
        fill="#fff"
        d="M84.7178 3.46758c3.9101-2.15824 8.6543-2.15824 12.5644 0L163.09 39.7919c4.145 2.2877 6.718 6.6474 6.718 11.3814v71.6537c0 4.734-2.573 9.093-6.718 11.381l-65.8078 36.324c-3.9101 2.159-8.6543 2.159-12.5644 0l-65.8083-36.324c-4.1445-2.288-6.7178-6.647-6.7178-11.381V51.1733c0-4.734 2.5733-9.0937 6.7178-11.3814L84.7178 3.46758z"
      />
      <g strokeWidth=".8" strokeLinejoin="round">
        <path
          fill="#FF7BEF"
          stroke="#FF7BEF"
          d="M90.125 12l34.063 18.75L90.125 49.5 56.0625 30.75 90.125 12z"
        />
        <path
          fill="#FF55EA"
          stroke="#FF55EA"
          d="M56.0625 30.75L90.125 49.5 56.0625 68.25 22 49.5l34.0625-18.75zM124.187 30.75L158.25 49.5l-34.063 18.75L90.125 49.5l34.062-18.75z"
        />
        <path
          fill="#FF3FE6"
          stroke="#FF3FE6"
          d="M90.125 49.5l34.063 18.75L90.125 87 56.0625 68.25 90.125 49.5zM124.188 68.25L158.25 87V49.5l-34.062 18.75zM56.0625 68.25L22 49.5V87l34.0625-18.75z"
        />
        <path
          fill="#FF2BE6"
          stroke="#FF2BE6"
          d="M124.187 68.25L158.25 87l-34.063 18.75L90.125 87l34.062-18.75zM56.0625 68.25L90.125 87l-34.0625 18.75L22 87l34.0625-18.75z"
        />
        <path
          fill="#F01EDC"
          stroke="#F01EDC"
          d="M90.125 87l34.063 18.75-34.063 18.75-34.0625-18.75L90.125 87zM124.188 105.75l34.062 18.75V87l-34.062 18.75zM56.0625 105.75L22 87v37.5l34.0625-18.75z"
        />
        <path
          fill="#D818C4"
          stroke="#D818C4"
          d="M124.187 105.75l34.063 18.75-34.063 18.75-34.062-18.75 34.062-18.75zM56.0625 105.75L90.125 124.5l-34.0625 18.75L22 124.5l34.0625-18.75z"
        />
        <path
          fill="#B0158F"
          stroke="#B0158F"
          d="M90.125 124.5l34.063 18.75L90.125 162l-34.0625-18.75L90.125 124.5z"
        />
      </g>
      <path
        fill="url(#onacea-shade)"
        d="M90.125 12L158.25 49.5V124.5L90.125 162 22 124.5V49.5z"
      />
      <g transform="translate(0 2.5)">
        <g
          className="onacea-logo-outline"
          fill="#fff"
          stroke="#fff"
          strokeWidth="6"
          strokeLinejoin="round"
        >
          <use href="#onacea-word" />
        </g>
        <use className="onacea-logo-word" href="#onacea-word" fill="#3A0A33" />
      </g>
    </svg>
  );
}

interface CubeCell {
  fill: string;
  /** Half cells from the vertical axis of the cube: negative to the left, positive to the right. */
  column: number;
  /** Half cells from the top of the cube. */
  row: number;
  outline: string;
}

/** The diamonds of the cube, and the half diamonds at its sides, from top to bottom. */
export const CUBE_CELLS: readonly CubeCell[] = [
  {
    fill: "#FF7BEF",
    column: 0,
    row: 0,
    outline: "M90.125 12l34.063 18.75L90.125 49.5 56.0625 30.75 90.125 12z",
  },
  {
    fill: "#FF55EA",
    column: -1,
    row: 1,
    outline: "M56.0625 30.75L90.125 49.5 56.0625 68.25 22 49.5l34.0625-18.75z",
  },
  {
    fill: "#FF55EA",
    column: 1,
    row: 1,
    outline: "M124.187 30.75L158.25 49.5l-34.063 18.75L90.125 49.5l34.062-18.75z",
  },
  {
    fill: "#FF3FE6",
    column: 0,
    row: 2,
    outline: "M90.125 49.5l34.063 18.75L90.125 87 56.0625 68.25 90.125 49.5z",
  },
  {
    fill: "#FF3FE6",
    column: 2,
    row: 2,
    outline: "M124.188 68.25L158.25 87V49.5l-34.062 18.75z",
  },
  {
    fill: "#FF3FE6",
    column: -2,
    row: 2,
    outline: "M56.0625 68.25L22 49.5V87l34.0625-18.75z",
  },
  {
    fill: "#FF2BE6",
    column: 1,
    row: 3,
    outline: "M124.187 68.25L158.25 87l-34.063 18.75L90.125 87l34.062-18.75z",
  },
  {
    fill: "#FF2BE6",
    column: -1,
    row: 3,
    outline: "M56.0625 68.25L90.125 87l-34.0625 18.75L22 87l34.0625-18.75z",
  },
  {
    fill: "#F01EDC",
    column: 0,
    row: 4,
    outline: "M90.125 87l34.063 18.75-34.063 18.75-34.0625-18.75L90.125 87z",
  },
  {
    fill: "#F01EDC",
    column: 2,
    row: 4,
    outline: "M124.188 105.75l34.062 18.75V87l-34.062 18.75z",
  },
  {
    fill: "#F01EDC",
    column: -2,
    row: 4,
    outline: "M56.0625 105.75L22 87v37.5l34.0625-18.75z",
  },
  {
    fill: "#D818C4",
    column: 1,
    row: 5,
    outline: "M124.187 105.75l34.063 18.75-34.063 18.75-34.062-18.75 34.062-18.75z",
  },
  {
    fill: "#D818C4",
    column: -1,
    row: 5,
    outline: "M56.0625 105.75L90.125 124.5l-34.0625 18.75L22 124.5l34.0625-18.75z",
  },
  {
    fill: "#B0158F",
    column: 0,
    row: 6,
    outline: "M90.125 124.5l34.063 18.75L90.125 162l-34.0625-18.75L90.125 124.5z",
  },
];

/** The position in `CUBE_CELLS` of the cell that belongs to the top piece. */
export const TOP_CELL_INDEX = 0;

/** The light from above that shades the whole cube. */
export function CubeShade({ id }: { id: string }) {
  return (
    <linearGradient
      id={id}
      x1="0"
      y1="12"
      x2="0"
      y2="162"
      gradientUnits="userSpaceOnUse"
    >
      <stop offset="0" stopColor="#fff" stopOpacity=".22" />
      <stop offset=".45" stopColor="#fff" stopOpacity="0" />
      <stop offset="1" stopColor="#6B0A55" stopOpacity=".3" />
    </linearGradient>
  );
}

/** One cell with its share of the light, for a cell that is not in its place. */
export function ShadedCell({ cell, shadeId }: { cell: CubeCell; shadeId: string }) {
  return (
    <>
      <path
        fill={cell.fill}
        stroke={cell.fill}
        strokeWidth=".8"
        strokeLinejoin="round"
        d={cell.outline}
      />
      <path fill={`url(#${shadeId})`} d={cell.outline} />
    </>
  );
}

interface DisplacedCell {
  /** The position of the cell in `CUBE_CELLS`. */
  index: number;
  className: string;
  style: React.CSSProperties;
}

/**
 * Leaves 40 units free above the cube for the top piece to move into, and as
 * much below to keep the cube centred. The motion stays inside the view box, so
 * it does not depend on how a browser paints overflow under a CSS filter.
 */
export const SPLIT_VIEW_BOX = "6 -40 170 254";

/** The cube symbol without the wordmark. Decorative, so it is hidden from screen readers. */
export function OnaceaCubeMark({
  gradientId,
  className,
  outlined = false,
  hollow = false,
  splitTop = false,
  displacedCells = [],
}: {
  gradientId: string;
  className?: string;
  /** Draws the white hexagon of the full logo behind the cube. */
  outlined?: boolean;
  /** Leaves out the cells, so that only the hexagon of an outlined mark remains. */
  hollow?: boolean;
  /**
   * Draws the top tile and the border around it as a piece of its own, with the
   * class `onacea-cube-top-piece`, so that it can move apart from the rest.
   */
  splitTop?: boolean;
  /** Cells to draw on top of the cube with a style that moves them, leaving their places empty. */
  displacedCells?: readonly DisplacedCell[];
}) {
  const cellsInPlace = CUBE_CELLS.filter(
    (_, cellIndex) => !displacedCells.some(({ index }) => index === cellIndex),
  );
  const drawDisplacedCells = (cells: readonly DisplacedCell[]) =>
    cells.map(({ index, className: cellClassName, style }) => (
      <g key={index} className={cellClassName} style={style}>
        <ShadedCell cell={CUBE_CELLS[index]} shadeId={gradientId} />
      </g>
    ));

  const artwork = (
    <>
      {outlined && (
        <path
          fill="#fff"
          d="M84.7178 3.46758c3.9101-2.15824 8.6543-2.15824 12.5644 0L163.09 39.7919c4.145 2.2877 6.718 6.6474 6.718 11.3814v71.6537c0 4.734-2.573 9.093-6.718 11.381l-65.8078 36.324c-3.9101 2.159-8.6543 2.159-12.5644 0l-65.8083-36.324c-4.1445-2.288-6.7178-6.647-6.7178-11.381V51.1733c0-4.734 2.5733-9.0937 6.7178-11.3814L84.7178 3.46758z"
        />
      )}
      {!hollow && (
        <g strokeWidth=".8" strokeLinejoin="round">
          {cellsInPlace.map(({ fill, outline }) => (
            <path key={outline} fill={fill} stroke={fill} d={outline} />
          ))}
        </g>
      )}
      {!hollow && (
        <path
          fill={`url(#${gradientId})`}
          d="M90.125 12L158.25 49.5V124.5L90.125 162 22 124.5V49.5z"
        />
      )}
    </>
  );

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={splitTop ? SPLIT_VIEW_BOX : "6 0 170 174"}
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <CubeShade id={gradientId} />
        {splitTop && (
          <>
            {/* The cut follows the lower edges of the top tile, out past the border. */}
            <clipPath id={`${gradientId}-top`}>
              <path d="M-40 -22.1L90.125 49.5L220.25 -22.1z" />
            </clipPath>
            {/* Overlaps the top piece a little, so that no seam shows when they meet. */}
            <clipPath id={`${gradientId}-body`}>
              <path d="M-40 -22.7L90.125 48.9L220.25 -22.7V220H-40z" />
            </clipPath>
          </>
        )}
      </defs>
      {splitTop ? (
        <>
          <g clipPath={`url(#${gradientId}-body)`}>{artwork}</g>
          {drawDisplacedCells(displacedCells.filter(({ index }) => index !== TOP_CELL_INDEX))}
          <g className="onacea-cube-top-piece">
            <g clipPath={`url(#${gradientId}-top)`}>{artwork}</g>
            {drawDisplacedCells(displacedCells.filter(({ index }) => index === TOP_CELL_INDEX))}
          </g>
        </>
      ) : (
        <>
          {artwork}
          {drawDisplacedCells(displacedCells)}
        </>
      )}
    </svg>
  );
}
