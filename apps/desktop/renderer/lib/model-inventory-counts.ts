/** Counts describe a read, never evidence that a particular model is permitted. */
export function inventoryCount(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const count = typeof value === "string" ? Number(value) : value;
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

export function inventoryResponseCounts(headers: Headers): { rawModelCount?: number; visibleModelCount?: number } {
  return {
    rawModelCount: inventoryCount(headers.get("X-Model-Inventory-Raw-Count")),
    visibleModelCount: inventoryCount(headers.get("X-Model-Inventory-Visible-Count")),
  };
}

export function inventoryReadSummary(status: string | undefined, visible: number, raw?: number): string {
  if (status === "empty") return "Key 型号目录读取成功，原始返回 0 个型号。";
  if (visible === 0) return `Key 型号目录读取成功${raw === undefined ? "" : `，原始返回 ${raw} 个型号`}；当前范围没有可显示的图片或视频型号，旧记录仍保留。`;
  return `已读取${raw === undefined ? "" : ` ${raw} 个型号，当前范围显示`} ${visible} 个型号。目录读取与真实生成核验分别记录。`;
}
