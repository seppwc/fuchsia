const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { UNTOUCHED_CUBE, clickCube } = require("./cube-clicks");

describe("clickCube", () => {
  it("keeps the cube whole for 68 clicks", () => {
    const cube = clickTimes(68, UNTOUCHED_CUBE);

    assert.equal(cube.stage, "whole");
    assert.equal(cube.clickCount, 68);
  });

  it("collapses the cube on click 69", () => {
    const cube = clickTimes(69, UNTOUCHED_CUBE);

    assert.equal(cube.stage, "collapsed");
  });

  it("rebuilds a collapsed cube with firm cells and counts from 0 again", () => {
    const cube = clickCube({ stage: "collapsed", clickCount: 69, looseCells: [3, 8] }, 14, 0);

    assert.deepEqual(cube, { stage: "rebuilt", clickCount: 0, looseCells: [] });
  });

  it("collapses a rebuilt cube after 69 more clicks", () => {
    const cube = clickTimes(69, { stage: "rebuilt", clickCount: 0, looseCells: [] });

    assert.equal(cube.stage, "collapsed");
  });

  for (const [clicks, looseCellCount] of [
    [34, 0],
    [35, 1],
    [39, 1],
    [40, 2],
    [69, 7],
  ]) {
    it(`has ${looseCellCount} loose cells after ${clicks} clicks`, () => {
      const cube = clickTimes(clicks, UNTOUCHED_CUBE);

      assert.equal(cube.looseCells.length, looseCellCount);
    });
  }

  it("chooses the next loose cell by the random number, from those that are still firm", () => {
    const cube = clickCube({ stage: "whole", clickCount: 39, looseCells: [2] }, 4, 0.7);

    assert.deepEqual(cube.looseCells, [2, 3]);
  });

  function clickTimes(times, cube) {
    return Array.from({ length: times }).reduce((current) => clickCube(current, 14, 0), cube);
  }
});
