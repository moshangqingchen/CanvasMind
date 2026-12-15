import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { readUiPreference, writeUiPreference } from "../lib/ui-preferences";

const eventName = "supercanvas:studio-bookmarks";
const empty = () => null;
function listen(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(eventName, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(eventName, onChange);
  };
}

function parse(value: string | null) {
  try {
    const entries: unknown = value && JSON.parse(value);
    return new Set<string>(Array.isArray(entries) ? entries.filter(id => typeof id === "string") : []);
  } catch { return new Set<string>(); }
}

// Only project ids, model identities and bundled artwork names are stored. Never serialize the draft or credentials.
export function useStudioBookmarks(kind: "art" | "project" | "model" | "template") {
  const key = "supercanvas:studio:" + kind;
  const stored = useSyncExternalStore(listen, () => readUiPreference(key), empty);
  const [session, setSession] = useState<Set<string> | null>(null);
  const ids = useMemo(() => session ?? parse(stored), [session, stored]);
  const toggle = useCallback((id: string) => {
    const next = new Set(session ?? parse(readUiPreference(key)));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    if (writeUiPreference(key, JSON.stringify([...next]))) {
      setSession(null);
      window.dispatchEvent(new Event(eventName));
    } else setSession(next);
  }, [key, session]);
  return { ids, toggle, temporary: session !== null };
}
