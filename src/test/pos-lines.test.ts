import { describe, expect, it } from "vitest";

import { groupLines } from "@/features/pos/group-lines";

const line = (id: string, sent: boolean, price = 100) => ({
  id,
  sizeId: "adobo",
  name: "Adobo",
  price,
  regularPrice: null,
  sent,
  cancelled: false,
});

describe("groupLines", () => {
  it("counts servings together only when dish, price and state match", () => {
    const groups = groupLines([line("1", true), line("2", false), line("3", false)]);
    expect(groups.map((group) => [group.sent, group.ids])).toEqual([
      [true, ["1"]],
      [false, ["2", "3"]],
    ]);
    expect(groupLines([line("1", false), line("2", false, 90)])).toHaveLength(2);
  });
});
