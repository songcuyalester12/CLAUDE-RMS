import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { FormError, FormField } from "@/components/shared/form-field";
import { Button } from "@/components/ui/button";
import { IngredientPicker } from "@/features/inventory/ingredient-picker";
import { ingredientsQuery } from "@/features/inventory/inventory-service";
import { useRecordAction } from "@/lib/database";
import { saveDishOptions, type DishOption } from "./menu-service";

interface Answer {
  id: string;
  name: string;
  extra: string;
  ingredientId: string | null;
  quantity: string;
}

interface Question {
  key: string;
  label: string;
  answers: Answer[];
}

const blank = (): Answer => ({
  id: crypto.randomUUID(),
  name: "",
  extra: "",
  ingredientId: null,
  quantity: "",
});

function questionsOf(options: readonly DishOption[]): Question[] {
  const questions = new Map<string, Question>();
  for (const option of options) {
    const question = questions.get(option.label) ?? {
      key: option.id,
      label: option.label,
      answers: [],
    };
    question.answers.push({
      id: option.id,
      name: option.name,
      extra: option.extra ? String(option.extra) : "",
      ingredientId: option.ingredientId,
      quantity: option.quantity === null ? "" : String(option.quantity),
    });
    questions.set(option.label, question);
  }
  return [...questions.values()];
}

/** Where the choices of one dish are written: the question, its answers, and what each costs and uses. */
export function DishOptionsForm({
  itemId,
  restaurantId,
  options,
  close,
}: {
  itemId: string;
  restaurantId: string;
  options: readonly DishOption[];
  close: () => void;
}) {
  const save = useRecordAction(saveDishOptions);
  const stock = useQuery(ingredientsQuery);
  const ingredients = (stock.data ?? []).filter(
    (entry) => entry.restaurantId === restaurantId && entry.isActive,
  );
  const [questions, setQuestions] = useState(() => questionsOf(options));
  const [problem, setProblem] = useState<string | null>(null);

  const change = (key: string, next: (question: Question) => Question) =>
    setQuestions((all) => all.map((entry) => (entry.key === key ? next(entry) : entry)));
  const changeAnswer = (key: string, id: string, part: Partial<Answer>) =>
    change(key, (question) => ({
      ...question,
      answers: question.answers.map((entry) => (entry.id === id ? { ...entry, ...part } : entry)),
    }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const answers = questions.flatMap((question) =>
      question.answers.map((answer) => ({ ...answer, label: question.label.trim() })),
    );
    if (answers.some((answer) => !answer.label || !answer.name.trim())) {
      return setProblem("Fill in every question and choice, or remove the empty ones.");
    }
    if (answers.some((answer) => answer.ingredientId && !(Number(answer.quantity) > 0))) {
      return setProblem("Enter how much stock each choice uses.");
    }
    setProblem(null);
    try {
      await save.mutateAsync({
        itemId,
        options: answers.map((answer) => ({
          id: answer.id,
          label: answer.label,
          name: answer.name.trim(),
          extra: Number(answer.extra) || 0,
          ingredientId: answer.ingredientId,
          quantity: answer.ingredientId ? Number(answer.quantity) : null,
        })),
      });
      close();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Please try again.");
    }
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)}>
      {questions.map((question) => (
        <fieldset key={question.key} className="space-y-3 rounded-lg border p-3">
          <FormField
            label="Question"
            placeholder="Meat, Flavor, Sweetness"
            value={question.label}
            maxLength={30}
            onChange={(event) =>
              change(question.key, (entry) => ({ ...entry, label: event.target.value }))
            }
          />
          {question.answers.map((answer) => {
            const used = ingredients.find((entry) => entry.id === answer.ingredientId);
            return (
              <div key={answer.id} className="space-y-2 border-t pt-3">
                <div className="grid grid-cols-2 gap-2">
                  <FormField
                    label="Choice"
                    value={answer.name}
                    maxLength={40}
                    onChange={(event) =>
                      changeAnswer(question.key, answer.id, { name: event.target.value })
                    }
                  />
                  <FormField
                    label="Extra price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0"
                    value={answer.extra}
                    onChange={(event) =>
                      changeAnswer(question.key, answer.id, { extra: event.target.value })
                    }
                  />
                </div>
                <IngredientPicker
                  label="Stock it uses (optional)"
                  placeholder="No stock"
                  value={answer.ingredientId}
                  options={ingredients}
                  onChange={(ingredientId) =>
                    changeAnswer(question.key, answer.id, { ingredientId })
                  }
                />
                {used && (
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <FormField
                        label={`How much per serving (${used.baseUnit})`}
                        type="number"
                        min="0"
                        step="any"
                        value={answer.quantity}
                        onChange={(event) =>
                          changeAnswer(question.key, answer.id, { quantity: event.target.value })
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11"
                      onClick={() =>
                        changeAnswer(question.key, answer.id, { ingredientId: null, quantity: "" })
                      }
                    >
                      No stock
                    </Button>
                  </div>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 text-destructive"
                  onClick={() =>
                    change(question.key, (entry) => ({
                      ...entry,
                      answers: entry.answers.filter((other) => other.id !== answer.id),
                    }))
                  }
                >
                  Remove this choice
                </Button>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                change(question.key, (entry) => ({
                  ...entry,
                  answers: [...entry.answers, blank()],
                }))
              }
            >
              Add a choice
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={() =>
                setQuestions((all) => all.filter((entry) => entry.key !== question.key))
              }
            >
              Remove question
            </Button>
          </div>
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full"
        onClick={() =>
          setQuestions((all) => [
            ...all,
            { key: crypto.randomUUID(), label: "", answers: [blank(), blank()] },
          ])
        }
      >
        Add a question
      </Button>
      <FormError message={problem} />
      <Button type="submit" className="h-11 w-full" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save choices"}
      </Button>
    </form>
  );
}
