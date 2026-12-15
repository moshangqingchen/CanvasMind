import type { ModelDescriptor } from "@super-canvas/providers";

export function isSecureOmni12Contract(model: Pick<ModelDescriptor, "metadata"> | null | undefined): boolean {
  return model?.metadata?.secureOmni12Contract === true && model.metadata.secureOmni12ModelId === "omni-1.2-flash" &&
    model.metadata.supplier === "secure" && model.metadata.documentationUrl === "https://token.secure-skill.com/docs";
}

/** Derived preview facts never become saved node parameters or request fields. */
export function secureOmni12PriceContext(model: Pick<ModelDescriptor, "metadata"> | null | undefined,
  assets: readonly { id: string; kind: string }[] | undefined, durations: Readonly<Record<string, number>> | undefined): Record<string, unknown> {
  if (!isSecureOmni12Contract(model)) return {};
  const videos = assets?.filter(asset => asset.kind === "video");
  if (!videos?.length) return { has_reference_video: assets ? false : undefined, reference_video_count: assets ? 0 : undefined, reference_video_seconds: undefined };
  const seconds = videos.length === 1 ? durations?.[videos[0]!.id] : undefined;
  return { has_reference_video: true, reference_video_count: videos.length,
    reference_video_seconds: typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 && seconds <= 30 ? seconds : undefined };
}
