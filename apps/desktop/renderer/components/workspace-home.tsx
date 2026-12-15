"use client";

import dynamic from "next/dynamic";
import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { HOME_VIEW_KEY, readUiPreference } from "../lib/ui-preferences";

const NeuralWorkspace = dynamic(() => import("./neural-workspace").then(mod => mod.NeuralWorkspace), {
  ssr: false,
  loading: HomeLoading,
});

function HomeLoading() {
  return <div role="status" aria-label="正在打开工作台" style={{ minHeight: "100dvh", background: "var(--surface-canvas)" }} />;
}

// Read the local choice at route entry. Other windows must not navigate a live workspace.
const subscribe = () => () => {};
const homeView = () => readUiPreference(HOME_VIEW_KEY) === "creative" ? "creative" : "classic";
const serverView = () => null;

export function WorkspaceHome() {
  const router = useRouter();
  const view = useSyncExternalStore(subscribe, homeView, serverView);
  useEffect(() => {
    if (view === "creative") router.replace("/create");
  }, [router, view]);
  return view === "classic" ? <NeuralWorkspace /> : <HomeLoading />;
}
