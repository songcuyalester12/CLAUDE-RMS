import { describe, expect, it } from "vitest";

import { chosenOptions } from "./dish-options";

const groups = [
  {
    label: "Meat",
    options: [
      { id: "p", name: "Pork", extra: 0 },
      { id: "c", name: "Chicken", extra: 15 },
    ],
  },
  { label: "Sweetness", options: [{ id: "h", name: "50%", extra: 0 }] },
];

describe("choices picked for a dish", () => {
  it("are named and priced the way the database will do it", () => {
    expect(chosenOptions(groups, ["h", "c"])).toEqual({
      names: ["Chicken", "Sweetness 50%"],
      extra: 15,
      complete: true,
    });
  });

  it("are not complete until every question has an answer", () => {
    expect(chosenOptions(groups, ["p"]).complete).toBe(false);
    expect(chosenOptions([], []).complete).toBe(true);
  });
});
