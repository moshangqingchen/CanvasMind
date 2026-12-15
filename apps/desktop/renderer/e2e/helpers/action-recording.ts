import type { Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { access, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";

const execute = promisify(execFile);
const delay = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));
interface Probe {
  streams: Array<{ codec_name?: string; width?: number; height?: number; pix_fmt?: string;
    color_range?: string; color_space?: string; color_transfer?: string; color_primaries?: string; avg_frame_rate?: string }>;
  format: { duration?: string };
}

/** Existing explicitly configured tools only: no PATH lookup, install or download. */
async function recordingTools() {
  const ffmpeg = process.env.NEURAL_FFMPEG_PATH;
  if (!ffmpeg) throw new Error("Recording requires the existing NEURAL_FFMPEG_PATH executable");
  await access(ffmpeg);
  const candidates = process.env.NEURAL_FFPROBE_PATH ? [process.env.NEURAL_FFPROBE_PATH]
    : [join(dirname(ffmpeg), process.platform === "win32" ? "ffprobe.exe" : "ffprobe"), join(dirname(ffmpeg), "ffprobe-win64.exe")];
  for (const ffprobe of candidates) {
    if (await access(ffprobe).then(() => true, () => false)) return { ffmpeg, ffprobe };
  }
  throw new Error("Set NEURAL_FFPROBE_PATH to an existing ffprobe, or provide it beside NEURAL_FFMPEG_PATH; recording does not search PATH");
}

async function probe(file: string, executable: string): Promise<Probe> {
  const result = await execute(executable, ["-v", "error", "-select_streams", "v:0", "-show_entries",
    "stream=codec_name,width,height,pix_fmt,color_range,color_space,color_transfer,color_primaries,avg_frame_rate:format=duration", "-of", "json", file],
  { windowsHide: true, encoding: "utf8", timeout: 30_000, maxBuffer: 1_048_576 });
  return JSON.parse(result.stdout) as Probe;
}

/** Starts after fixture readiness. It does not change page pixels or add an overlay. */
export async function startActionRecording(page: Page, evidenceDirectory: string) {
  const tools = await recordingTools();
  await mkdir(evidenceDirectory, { recursive: true });
  const raw = join(evidenceDirectory, "original-playwright.webm");
  const markers: Array<{ action: string; milliseconds: number }> = [];
  let firstReceived = 0, firstTimestamp = 0, lastTimestamp = 0, frames = 0;
  let sourceFirstTimestamp: number | undefined, sourceLastTimestamp = 0;
  let firstFreshReceivedWallTime = 0;
  const captureState: { readyWallTime?: number } = {};
  const staleFrameTimestamps: number[] = [];
  let lastFrame: Buffer | undefined, firstWrite: Promise<void> | undefined;
  let started = false, stopped = false;
  const captureRequestedWallTime = Date.now();
  const captureRequestedPerformanceTime = performance.now();
  const firstDeadline = captureRequestedPerformanceTime + 5000;
  await page.screencast.start({ path: raw, size: { width: 1600, height: 1000 }, quality: 100,
    onFrame: frame => {
      frames++;
      sourceFirstTimestamp ??= frame.timestamp;
      sourceLastTimestamp = frame.timestamp;
      const receivedWallTime = Date.now();
      // Recorder startup can buffer frames for several seconds. Keep them in
      // the original, but begin actions only after a frame captured once the
      // start call has returned, not merely after the server capture request.
      if (captureState.readyWallTime === undefined || frame.timestamp < captureState.readyWallTime ||
          (!firstReceived && receivedWallTime - frame.timestamp > 100)) {
        staleFrameTimestamps.push(frame.timestamp);
        return;
      }
      lastTimestamp = frame.timestamp;
      lastFrame = frame.data;
      if (!firstReceived) {
        firstReceived = performance.now(); firstTimestamp = frame.timestamp;
        firstFreshReceivedWallTime = receivedWallTime;
        firstWrite = writeFile(join(evidenceDirectory, "first-browser-frame.jpg"), frame.data);
      }
    },
  });
  const captureReadyWallTime = Date.now();
  captureState.readyWallTime = captureReadyWallTime;
  started = true;
  while (!firstReceived && performance.now() < firstDeadline) await delay(20);
  if (!firstReceived || firstReceived > firstDeadline) {
    await page.screencast.stop();
    await firstWrite;
    await writeFile(join(evidenceDirectory, "actions.json"), JSON.stringify({ raw, captureRequestedWallTime, captureReadyWallTime,
      captureRequestedPerformanceTime, sourceFirstTimestamp, sourceLastTimestamp, receivedFrames: frames,
      staleFrameTimestamps, firstTimestamp, firstFreshReceivedWallTime, firstFrameTimeout: true, markers }, null, 2), "utf8");
    throw new Error("The ready page did not deliver a fresh screencast frame within 5 seconds of the capture request");
  }
  await firstWrite;
  const elapsed = () => performance.now() - firstReceived;
  const mark = (action: string) => { markers.push({ action, milliseconds: Math.round(elapsed()) }); };
  const record = () => ({ source: "Playwright public page.screencast API", raw,
    captureRequestedWallTime, captureReadyWallTime, captureRequestedPerformanceTime, sourceFirstTimestamp, sourceLastTimestamp,
    freshFrameMaxAgeMilliseconds: 100,
    firstTimestamp, lastTimestamp, firstReceived, firstFreshReceivedWallTime,
    firstFreshDeliveryLatencyMilliseconds: firstFreshReceivedWallTime - firstTimestamp,
    staleFrameTimestamps, staleReceivedFrames: staleFrameTimestamps.length,
    receivedFrames: frames, freshReceivedFrames: frames - staleFrameTimestamps.length,
    realCapturedSeconds: (lastTimestamp - firstTimestamp) / 1000, markers,
    modifiesPagePixels: false, retimesActions: false, insertsGeneratedFrames: false });
  mark("ready-browser-first-frame");
  return {
    mark, elapsed,
    async waitUntil(milliseconds: number) { await delay(Math.max(0, milliseconds - elapsed())); },
    async stop() {
      if (!started || stopped) return;
      stopped = true; mark("capture-stop-requested");
      await page.screencast.stop();
      if (lastFrame) await writeFile(join(evidenceDirectory, "last-browser-frame.jpg"), lastFrame);
      await writeFile(join(evidenceDirectory, "actions.json"), JSON.stringify(record(), null, 2), "utf8");
    },
    async exportWebm(output: string, seconds = 10) {
      if (!stopped) throw new Error("Stop recording before exporting its unchanged action interval");
      const source = await probe(raw, tools.ffprobe);
      await writeFile(join(evidenceDirectory, "original-ffprobe.json"), JSON.stringify(source, null, 2), "utf8");
      const stream = source.streams[0];
      if (stream?.width !== 1600 || stream.height !== 1000) throw new Error("Unexpected source recording dimensions");
      const trimOffsetSeconds = sourceFirstTimestamp === undefined ? Number.NaN : (firstTimestamp - sourceFirstTimestamp) / 1000;
      const sourceDuration = Number(source.format.duration);
      const deliveryLatency = firstFreshReceivedWallTime - firstTimestamp;
      if (deliveryLatency < -50 || deliveryLatency > 250)
        throw new Error(`The action origin is not a current browser frame: delivery latency ${deliveryLatency}ms`);
      if (!Number.isFinite(trimOffsetSeconds) || trimOffsetSeconds < 0)
        throw new Error("Source recording has no valid fresh-frame trim origin");
      if (!Number.isFinite(sourceDuration) || sourceDuration < trimOffsetSeconds + seconds)
        throw new Error(`Source recording is shorter than the fresh action interval: ${sourceDuration} < ${trimOffsetSeconds} + ${seconds}`);
      // Chromium sends full-range JPEG. Playwright's encoder does not explicitly
      // convert its range, producing full-range VP8 on the installed FFmpeg.
      // Trust the recorded metadata; never guess an unknown input range/matrix.
      const range = stream.color_range === "pc" ? "full" : stream.color_range === "tv" ? "limited" : undefined;
      const matrix = stream.color_space === "bt470bg" || stream.color_space === "smpte170m" ? "bt601"
        : stream.color_space === "bt709" ? "bt709" : undefined;
      if (!range || !matrix) throw new Error(`Unrecognised source color metadata: ${stream.color_range}/${stream.color_space}`);
      const filter = `scale=in_range=${range}:out_range=limited:in_color_matrix=${matrix}:out_color_matrix=bt709,format=yuv420p`;
      const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-ss", String(trimOffsetSeconds), "-t", String(seconds), "-an", "-vf", filter,
        "-c:v", "libvpx-vp9", "-deadline", "realtime", "-cpu-used", "5", "-row-mt", "1", "-threads", "2", "-crf", "18", "-b:v", "0",
        "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "iec61966-2-1", output];
      await mkdir(dirname(output), { recursive: true });
      await writeFile(join(evidenceDirectory, "encoding.json"), JSON.stringify({ executable: tools.ffmpeg, args,
        trim: { fromSeconds: trimOffsetSeconds, untilSeconds: trimOffsetSeconds + seconds, durationSeconds: seconds,
          reason: "Start at a browser frame delivered within 100ms of capture after recorder startup; discard buffered startup frames and the recorder tail outside these unchanged action timestamps",
          captureRequestedWallTime, captureReadyWallTime, sourceFirstTimestamp, firstTimestamp, firstFreshReceivedWallTime,
          firstFreshDeliveryLatencyMilliseconds: firstFreshReceivedWallTime - firstTimestamp, sourceDuration },
        timelineMapping: { outputZeroBrowserTimestamp: firstTimestamp, actionClockOrigin: "first fresh frame callback performance.now()",
          samples: [1, 5, 9].filter(value => value <= seconds).map(outputSeconds => ({ outputSeconds,
            sourceSeconds: trimOffsetSeconds + outputSeconds, browserTimestamp: firstTimestamp + outputSeconds * 1000 })) },
        colorConversion: { inputRange: range, inputMatrix: matrix, outputRange: "limited", outputMatrix: "bt709", transfer: "sRGB" },
        spatialResize: false, playbackRate: 1, frameInterpolation: false }, null, 2), "utf8");
      const encoded = await execute(tools.ffmpeg, args, { windowsHide: true, encoding: "utf8", timeout: 120_000, maxBuffer: 1_048_576 });
      await writeFile(join(evidenceDirectory, "encoding-stderr.txt"), encoded.stderr, "utf8");
      const result = await probe(output, tools.ffprobe);
      await writeFile(join(evidenceDirectory, "final-ffprobe.json"), JSON.stringify(result, null, 2), "utf8");
      const final = result.streams[0], duration = Number(result.format.duration);
      if (final?.width !== 1600 || final.height !== 1000 || final.color_range !== "tv" || final.color_space !== "bt709"
        || duration < 8 || duration > 12 || Math.abs(duration - seconds) > .1)
        throw new Error(`Unexpected exported recording metadata: ${JSON.stringify(result)}`);
      return result;
    },
  };
}
