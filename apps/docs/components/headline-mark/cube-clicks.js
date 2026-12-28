const CLICKS_TO_COLLAPSE = 69;
const CLICKS_BEFORE_LOOSENING = 30;
const CLICKS_PER_LOOSE_CELL = 5;

/**
 * `whole` cubes snap their top piece on each click. A `collapsed` cube has lost
 * its cells, and a `rebuilt` one has just got them back. `looseCells` holds the
 * indexes of the cells that sit crooked, in the order in which they came loose.
 *
 * @typedef {{
 *   stage: "whole" | "collapsed" | "rebuilt",
 *   clickCount: number,
 *   looseCells: readonly number[],
 * }} CubeState
 */

/** @type {CubeState} */
const UNTOUCHED_CUBE = { stage: "whole", clickCount: 0, looseCells: [] };

/**
 * @param {CubeState} cube
 * @param {number} cellCount
 * @param {number} randomNumber From 0 up to 1. Chooses the cell that comes loose, if one does.
 * @returns {CubeState}
 */
function clickCube({ stage, clickCount, looseCells }, cellCount, randomNumber) {
  if (stage === "collapsed") {
    return { stage: "rebuilt", clickCount: 0, looseCells: [] };
  }

  const nextClickCount = clickCount + 1;
  return {
    stage: nextClickCount === CLICKS_TO_COLLAPSE ? "collapsed" : "whole",
    clickCount: nextClickCount,
    looseCells: loosensCell(nextClickCount)
      ? [...looseCells, pickFirmCell(looseCells, cellCount, randomNumber)]
      : looseCells,
  };
}

/**
 * @param {number} clickCount
 * @returns {boolean} Whether this click knocks a cell loose.
 */
function loosensCell(clickCount) {
  return clickCount > CLICKS_BEFORE_LOOSENING && clickCount % CLICKS_PER_LOOSE_CELL === 0;
}

function pickFirmCell(looseCells, cellCount, randomNumber) {
  const firmCells = Array.from({ length: cellCount }, (_, index) => index).filter(
    (index) => !looseCells.includes(index),
  );
  return firmCells[Math.floor(randomNumber * firmCells.length)];
}

module.exports = { UNTOUCHED_CUBE, clickCube, loosensCell };
