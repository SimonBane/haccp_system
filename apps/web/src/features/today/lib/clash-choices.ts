/** Whose record stays. */
export type Choice = "current" | "mine";

export type ClashToChoose = {
  key: string;
  /** When the other record was saved. */
  recordedAt: string;
  /** Mine can be saved as it stands, or put right in its row. */
  canReplace: boolean;
};

export type Choices = Readonly<
  Record<string, { recordedAt: string; choice: Choice }>
>;

/** Null until chosen, and again once the other record is a newer one. */
export function choiceOf(
  choices: Choices,
  { key, recordedAt, canReplace }: ClashToChoose,
): Choice | null {
  const chosen = choices[key];
  if (!chosen || chosen.recordedAt !== recordedAt) return null;
  return chosen.choice === "mine" && !canReplace ? null : chosen.choice;
}

export function chooseOne(
  choices: Choices,
  { key, recordedAt }: ClashToChoose,
  choice: Choice,
): Choices {
  return { ...choices, [key]: { recordedAt, choice } };
}

export function chooseAll(
  choices: Choices,
  clashes: readonly ClashToChoose[],
  choice: Choice,
): Choices {
  return clashes
    .filter((clash) => choice === "current" || clash.canReplace)
    .reduce((all, clash) => chooseOne(all, clash, choice), choices);
}

/** The keys by what was chosen; `left` still need a choice. */
export function sortChoices(
  choices: Choices,
  clashes: readonly ClashToChoose[],
): { kept: string[]; replaced: string[]; left: string[] } {
  const keysWith = (choice: Choice | null) =>
    clashes
      .filter((clash) => choiceOf(choices, clash) === choice)
      .map((clash) => clash.key);
  return {
    kept: keysWith("current"),
    replaced: keysWith("mine"),
    left: keysWith(null),
  };
}
