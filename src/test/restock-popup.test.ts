import { expect, it } from "vitest";

import { freshItems } from "@/features/restock/fresh";

it("pops up once for each item, again when it runs out, and again after it was restocked", () => {
  const low = { id: "a", status: "low" };
  const first = freshItems([low], new Set());
  expect(first.fresh).toEqual([low]);
  expect(freshItems([low], first.keys).fresh).toEqual([]);

  const out = freshItems([{ id: "a", status: "out" }], first.keys);
  expect(out.fresh).toHaveLength(1);

  // Restocked, so it leaves the list; running low later is news again.
  const restocked = freshItems([], out.keys);
  expect(freshItems([low], restocked.keys).fresh).toEqual([low]);
});
