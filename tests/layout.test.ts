import { describe, expect, it } from "vitest";
import { findSlot, placeNew, resizeItem } from "@/lib/canvas/layout";

describe("layout", () => {
  it("fills the first gap left to right, top to bottom", () => {
    let l = placeNew([], "a", "m");
    l = placeNew(l, "b", "m");
    l = placeNew(l, "c", "s");
    expect(l.map(({ i, x, y }) => [i, x, y])).toEqual([
      ["a", 0, 0],
      ["b", 6, 0],
      ["c", 0, 5],
    ]);
  });

  it("never moves existing items when adding", () => {
    const before = [{ i: "a", x: 3, y: 2, w: 4, h: 3 }];
    const after = placeNew(before, "b", "xl");
    expect(after[0]).toEqual(before[0]);
    expect(after[1].y).toBeGreaterThanOrEqual(5);
  });

  it("resizes in place when there is room, else moves only the edited item", () => {
    const l = [
      { i: "a", x: 0, y: 0, w: 6, h: 5 },
      { i: "b", x: 6, y: 0, w: 6, h: 5 },
    ];
    const grown = resizeItem(l, "a", "xl");
    expect(grown.find((x) => x.i === "b")).toEqual(l[1]);
    expect(grown.find((x) => x.i === "a")).toMatchObject({ x: 0, y: 5, w: 12 });
    const shrunk = resizeItem(l, "a", "s");
    expect(shrunk.find((x) => x.i === "a")).toMatchObject({ x: 0, y: 0, w: 3, h: 3 });
  });

  it("finds space below a full row", () => {
    expect(findSlot([{ i: "a", x: 0, y: 0, w: 12, h: 4 }], 6, 3)).toEqual({ x: 0, y: 4 });
  });
});
