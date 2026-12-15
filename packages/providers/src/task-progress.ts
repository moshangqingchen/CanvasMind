/** Keep the core fraction contract. "auto" preserves legacy custom REST mappings
 * that allow both fractions and percentages. Explicit percent signs always win. */
export function normalizeTaskProgress(value: unknown, unit: "fraction" | "percent" | "auto"): number | undefined {
  let amount: number;
  if (typeof value === "number") {
    amount = value;
  } else if (typeof value === "string" && value.length <= 48) {
    const match = /^(\d+(?:\.\d+)?|\.\d+)\s*([%％]?)$/u.exec(value.trim());
    if (!match) return;
    if (match[2]) unit = "percent";
    amount = Number(match[1]);
  } else return;

  // Do not turn invalid readings (e.g. -1 for unknown) into 0% or 100%.
  if (!Number.isFinite(amount) || amount < 0 || amount > 100) return;
  if (unit === "percent" || (unit === "auto" && amount > 1)) return amount / 100;
  return amount <= 1 ? amount : undefined;
}
