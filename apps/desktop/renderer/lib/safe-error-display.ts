const hiddenStackField = /^(?:stack|stacktrace|stack_trace|traceback|callstack)$/iu;
const stackFrame = /^\s*(?:at\s+.+(?:\([^)]*(?::\d+(?::\d+)?|<anonymous>|native)[^)]*\)|:\d+(?::\d+)?|\(native\))|\.{3}\s+\d+\s+(?:more|common frames omitted))\s*$/u;
const tracebackStart = /(?:^|：)\s*Traceback \(most recent call last\):\s*$/u;

/** Display only. Callers retain the original object/text for diagnostics and copy. */
export function safeErrorDisplay(value: string | null | undefined, fallback = "错误包含内部调用信息，请复制诊断信息排查。"): string {
  if (!value) return value ?? "";
  const trimmed = value.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") return JSON.stringify(safeErrorRecord(parsed), null, 2);
    } catch { /* Plain provider text is not required to be JSON. */ }
  }
  let inTraceback = false;
  const visible: string[] = [];
  for (const line of value.split(/\r?\n/u)) {
    if (tracebackStart.test(line)) { inTraceback = true; continue; }
    if (inTraceback && (/^\s/u.test(line) || !line.trim())) continue;
    if (inTraceback) inTraceback = false;
    if (stackFrame.test(line) || /^\s*File ".+", line \d+/u.test(line)) continue;
    visible.push(line);
  }
  return visible.join("\n").trim() || fallback;
}

/** Sanitize a fresh presentation tree, never the saved error/evidence object. */
export function safeErrorRecord(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return safeErrorDisplay(value);
  if (!value || typeof value !== "object") return value;
  if (seen.has(value)) return "[循环引用]";
  seen.add(value);
  const result = Array.isArray(value)
    ? value.map(item => safeErrorRecord(item, seen))
    : Object.fromEntries(Object.entries(value).filter(([key]) => !hiddenStackField.test(key))
      .map(([key, item]) => [key, safeErrorRecord(item, seen)]));
  seen.delete(value);
  return result;
}
