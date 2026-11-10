export type BasketDecision =
  | { action: "add"; item: string }
  | { action: "empty" }
  | { action: "not-foreground" }
  | { action: "flush"; text: string; count: number };

/**
 * Decide what an Ask Kiro press should do from the copied selection and basket.
 *
 * This function has no side effects. The basket flow owns queue mutation,
 * clipboard handling, focus, and feedback around the returned decision.
 */
export function decide(
  copied: string,
  items: readonly string[],
  kiroFront: boolean,
): BasketDecision {
  const item = copied.trim();

  if (item !== "") return { action: "add", item };
  if (items.length === 0) return { action: "empty" };
  if (!kiroFront) return { action: "not-foreground" };

  return {
    action: "flush",
    text: items.join("\n\n"),
    count: items.length,
  };
}
