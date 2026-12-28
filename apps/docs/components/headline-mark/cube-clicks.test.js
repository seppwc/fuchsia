const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { UNTOUCHED_CUBE, clickCube } = require("./cube-clicks");

describe("clickCube", () => {
  it("keeps the cube whole for 68 clicks", () => {
    const cube = clickTimes(68, UNTOUCHED_CUBE);

    assert.deepEqual(cube, { stage: "whole", clickCount: 68 });
  });

  it("collapses the cube on click 69", () => {
    const cube = clickTimes(69, UNTOUCHED_CUBE);

    assert.equal(cube.stage, "collapsed");
  });

  it("rebuilds a collapsed cube and counts from 0 again", () => {
    const cube = clickCube({ stage: "collapsed", clickCount: 69 });

    assert.deepEqual(cube, { stage: "rebuilt", clickCount: 0 });
  });

  it("collapses a rebuilt cube after 69 more clicks", () => {
    const cube = clickTimes(69, { stage: "rebuilt", clickCount: 0 });

    assert.equal(cube.stage, "collapsed");
  });

  function clickTimes(times, cube) {
    return Array.from({ length: times }).reduce(clickCube, cube);
  }
});
