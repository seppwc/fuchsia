const CLICKS_TO_COLLAPSE = 69;

/**
 * `whole` cubes snap their top piece on each click. A `collapsed` cube has lost
 * its cells, and a `rebuilt` one has just got them back.
 *
 * @typedef {{ stage: "whole" | "collapsed" | "rebuilt", clickCount: number }} CubeState
 */

/** @type {CubeState} */
const UNTOUCHED_CUBE = { stage: "whole", clickCount: 0 };

/**
 * @param {CubeState} cube
 * @returns {CubeState}
 */
function clickCube({ stage, clickCount }) {
  if (stage === "collapsed") {
    return { stage: "rebuilt", clickCount: 0 };
  }

  const nextClickCount = clickCount + 1;
  return {
    stage: nextClickCount === CLICKS_TO_COLLAPSE ? "collapsed" : "whole",
    clickCount: nextClickCount,
  };
}

module.exports = { UNTOUCHED_CUBE, clickCube };
