/** Display-only split of an existing tariff. Never rounds, converts or estimates. */
export function resolutionPriceParts(label: string | undefined): { amount: string; unit: string | null } {
  if (!label || label === "—") return { amount: "—", unit: null };
  // Match complete numeric tokens, preserving the source notation. In
  // particular, do not turn 1e-7 into 7 or a grouped 1,250 into 250.
  const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?`;
  const amount = `${number}(?:[–-]${number})?`;
  const tariff = new RegExp(String.raw`(?<![\w.,+\-–¥￥$])(?:(${amount})\s*(CNY|USD|RMB|credits|额度|积分|元)|([¥￥$])\s*(${amount}))\s*\/\s*`, "giu");
  // Count tariff starts separately from their unit text, so another rate is
  // never swallowed into the first unit (including unseparated prose rates).
  const matches = [...label.matchAll(tariff)];
  if (matches.length !== 1) return { amount: "—", unit: null };
  const match = matches[0]!;
  const unit = label.slice(match.index! + match[0].length).split(/[·；;（()\n]/u)[0]!.trim();
  if (!unit) return { amount: "—", unit: null };
  const historical = label.startsWith("上次 ") ? "（上次报价）" : "";
  return { amount: match[1] ?? match[4]!, unit: `${match[2] ?? match[3]} / ${unit}${historical}` };
}

export function resolutionPriceUnitNote(rows: readonly { label: string; unit: string | null }[]): string {
  const units = [...new Set(rows.flatMap(row => row.unit ? [row.unit] : []))];
  if (units.length <= 1) return `单位：${units[0] ?? "—"}`;
  return `单位：${rows.filter(row => row.unit).map(row => `${row.label} ${row.unit}`).join("；")}`;
}
