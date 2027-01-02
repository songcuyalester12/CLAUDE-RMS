import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DishOptionsForm } from "@/features/menu/dish-options-form";

const save = vi.fn().mockResolvedValue(undefined);
vi.mock("@/features/menu/menu-service", () => ({
  saveDishOptions: (input: unknown) => save(input),
}));
vi.mock("@/features/inventory/inventory-service", () => ({
  ingredientsQuery: { queryKey: ["ingredients"], queryFn: async () => [] },
}));

afterEach(cleanup);

const show = (close = () => {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DishOptionsForm itemId="item" restaurantId="r" options={[]} close={close} />
    </QueryClientProvider>,
  );

const type = (label: string, index: number, value: string) =>
  fireEvent.change(screen.getAllByLabelText(label)[index]!, { target: { value } });

describe("writing the choices of a dish", () => {
  it("saves a question with its choices and extra price", async () => {
    const close = vi.fn();
    show(close);
    fireEvent.click(screen.getByRole("button", { name: "Add a question" }));
    type("Question", 0, "Meat");
    type("Choice", 0, "Pork");
    type("Choice", 1, "Chicken");
    type("Extra price", 1, "15");
    fireEvent.click(screen.getByRole("button", { name: "Save choices" }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith({
      itemId: "item",
      options: [
        expect.objectContaining({ label: "Meat", name: "Pork", extra: 0, ingredientId: null }),
        expect.objectContaining({ label: "Meat", name: "Chicken", extra: 15, quantity: null }),
      ],
    });
  });

  it("does not save an empty choice", () => {
    save.mockClear();
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add a question" }));
    fireEvent.click(screen.getByRole("button", { name: "Save choices" }));
    expect(screen.getByText(/Fill in every question/)).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});
