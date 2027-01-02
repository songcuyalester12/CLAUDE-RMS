/** Choices on a single dish, such as pork or chicken. Every question takes one answer. */
export interface OptionGroup {
  label: string;
  options: readonly { id: string; name: string; extra: number; soldOut?: boolean }[];
}

export function chosenOptions(groups: readonly OptionGroup[], ids: readonly string[]) {
  const picked = groups.flatMap((group) =>
    group.options
      .filter((option) => ids.includes(option.id))
      .map((option) => ({ label: group.label, ...option })),
  );
  return {
    // A number alone, such as "50%", would not say what it is about.
    names: picked.map((option) =>
      /^[0-9]/.test(option.name) ? `${option.label} ${option.name}` : option.name,
    ),
    extra: picked.reduce((sum, option) => sum + option.extra, 0),
    complete: groups.every((group) => group.options.some((option) => ids.includes(option.id))),
  };
}
