import { describe, expect, it } from "vitest";
import { arrange, move } from "./category-layout";

describe("category layout", () => {
  const names = ["Beef", "Chicken", "Milk Tea", "Rice"];

  it("follows the saved order, and adds new categories at the end, shown", () => {
    const layout = [
      { name: "Milk Tea", hidden: false },
      { name: "Rice", hidden: true },
      { name: "Gone", hidden: false },
    ];
    expect(arrange(names, layout)).toEqual([
      { name: "Milk Tea", hidden: false },
      { name: "Rice", hidden: true },
      { name: "Beef", hidden: false },
      { name: "Chicken", hidden: false },
    ]);
  });

  it("is A to Z with everything shown when nothing is saved", () => {
    expect(arrange(["Rice", "Beef"], [])).toEqual([
      { name: "Beef", hidden: false },
      { name: "Rice", hidden: false },
    ]);
  });

  it("moves one entry, staying inside the list", () => {
    expect(move(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(move(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(move(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
  });
});
