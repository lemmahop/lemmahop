// Capture once, downsample to the same PCM format for all providers.
import { Travel } from "./travel.ts";
import { tutorUsage } from "./usage.ts";
import { tr } from "./words.ts";

const invoke = window.__TAURI__?.core.invoke;
function wav(chunks: Float32Array[], rate: number) {
  const samples = new Float32Array(chunks.reduce((n, a) => n + a.length, 0));
  let pos = 0;
  for (const a of chunks) {
    samples.set(a, pos);
    pos += a.length;
  }
  const ratio = rate / 16000,
    n = Math.floor(samples.length / ratio);
  if (n < 2400)
    throw Error("Hold a little longer, then release to transcribe.");
  const bytes = new Uint8Array(44 + n * 2),
    view = new DataView(bytes.buffer);
  function label(i: number, s: string) {
    bytes.set(new TextEncoder().encode(s), i);
  }
  label(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    let sum = 0,
      start = Math.floor(i * ratio),
      end = Math.max(start + 1, Math.floor((i + 1) * ratio));
    for (let j = start; j < end; j++) sum += samples[j];
    view.setInt16(
      44 + 2 * i,
      Math.max(-1, Math.min(1, sum / (end - start))) * 32767,
      true,
    );
  }
  return bytes;
}
// Ends a recording and gives it as WAV, or nothing if it is thrown away.
export type Stop = (
  cancel: boolean,
) => Uint8Array<ArrayBuffer> | undefined | Promise<Uint8Array | undefined>;
async function start(pulse: boolean): Promise<Stop> {
  if (pulse && invoke) {
    await invoke("studio", { request: { op: "micStart" } });
    return async (cancel: boolean) => {
      const data = await invoke<string>("studio", {
        request: { op: cancel ? "micDiscard" : "micStop" },
      });
      if (cancel) return;
      const pcm = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      return wav(
        [
          Float32Array.from(
            new Int16Array(pcm.buffer, 0, Math.floor(pcm.length / 2)),
            (v) => v / 32768,
          ),
        ],
        16000,
      );
    };
  }
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error("Microphone unavailable. Use the app, HTTPS or localhost.");
  const ctx = new AudioContext(),
    chunks: Float32Array[] = [];
  let stream: MediaStream | undefined;
  function stop() {
    stream?.getTracks().forEach((t) => t.stop());
    ctx.close();
  }
  try {
    await ctx.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1 },
    });
    const node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) =>
      chunks.push(e.inputBuffer.getChannelData(0).slice());
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination);
    return (cancel: boolean) => {
      node.disconnect();
      node.onaudioprocess = null;
      stop();
      if (!cancel) return wav(chunks, ctx.sampleRate);
    };
  } catch (e) {
    stop();
    throw e;
  }
}
// What is missing before a recording can be transcribed, or "" if nothing is.
// The answer comes before anybody speaks, so nothing is said for nothing.
export const missing: Record<string, string> = {
  model:
    "To speak, the app needs a speech model on this device. It is downloaded once.",
  cli: "To speak, whisper-cli has to be installed on this computer. It is part of whisper.cpp. You can also choose another service.",
  path: "The speech model you chose is not in its place any more.",
  format: "The speech model you chose cannot be read by whisper.cpp.",
  key: "The speech service you chose needs an API key.",
  server: "The speech server on this device does not answer. Is it running?",
  app: "Speech on the device works only in the app. Choose a web service instead.",
};
async function lacks(config: Omit<VoiceRequest, "op">) {
  let need = "";
  if (invoke)
    need = await invoke<string>("studio", {
      request: { ...config, op: "voiceReady" },
    });
  else if (config.provider === "local") need = "app";
  else if (!config.key && !Travel.local(config.url!)) need = "key";
  return need && need !== "ready"
    ? { need, text: missing[need] || String(need) }
    : null;
}
function encode(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s);
}
// What the desktop app or the speech service is asked to do.
export interface VoiceRequest {
  op: string;
  provider?: string;
  url?: string;
  key?: string;
  model?: string;
  // A speech model of the learner's own, on this device.
  path?: string;
  useSaved?: boolean;
  account?: string;
  prompt?: string;
  image?: string;
  // Only find out whether the service answers. The app sends a second of silence.
  test?: boolean;
  // For saving a key.
  purpose?: "voice" | "chat";
}
// Counts what a job sends, and stops it when that gets too much.
export interface Meter {
  check(provider: string): void;
  request(prompt: string, provider: string, model?: string): void;
}
async function send(
  config: VoiceRequest,
  bytes?: Uint8Array,
  meter?: Meter,
): Promise<string> {
  const { provider, op, key, model, prompt, image } = config;
  meter?.check(provider!);
  if (invoke) {
    const raw = await invoke<string>("studio", {
      request: {
        ...config,
        includeUsage: op === "chat",
        audio: bytes ? encode(bytes) : undefined,
      },
    });
    if (op !== "chat") return raw;
    const { answer, usage } = JSON.parse(raw);
    tutorUsage.record(provider!, usage);
    return answer;
  }
  if (["local", "chatgpt", "codex", "claude"].includes(provider!))
    throw Error("Open the native app or select a web service in Settings.");
  const router = provider === "router";
  const url = new URL(
    router
      ? "https://openrouter.ai/api/v1/" +
          (bytes ? "audio/transcriptions" : "chat/completions")
      : config.url!,
  );
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
    )
  )
    throw Error("Use HTTPS or HTTP on localhost.");
  const headers: Record<string, string> = key
    ? { Authorization: "Bearer " + key }
    : {};
  let body: FormData | string;
  if (bytes && !router) {
    body = new FormData();
    body.append(
      "file",
      new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "audio/wav" }),
      "voice.wav",
    );
    body.append("model", model!);
    body.append("response_format", "json");
  } else {
    headers["Content-Type"] = "application/json";
    const content = image
      ? [
          { type: "text", text: prompt },
          {
            type: "image_url",
            image_url: { url: "data:image/png;base64," + image },
          },
        ]
      : prompt;
    body = JSON.stringify(
      bytes
        ? { model, input_audio: { data: encode(bytes), format: "wav" } }
        : { model, messages: [{ role: "user", content }] },
    );
  }
  const res = await fetch(url, {
    headers,
    method: "POST",
    body,
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(150000),
  });
  if (!res.ok) {
    const said = (await res.json().catch(() => null))?.error?.message;
    throw Error(
      `Service returned HTTP ${res.status}.` +
        (said ? ` It says: “${String(said).slice(0, 300)}”` : ""),
    );
  }
  const data = await res.json();
  if (bytes) return data.text;
  const answer = data.choices?.[0]?.message?.content;
  if (answer) tutorUsage.record(provider!, data.usage);
  return answer;
}
// What a speech service answered, in the language of the app and with its own words.
function explain(error: unknown): string {
  const text = String(error).replace(/^Error: /, ""),
    [, code, said] =
      text.match(/^Service returned HTTP (\d+)\.(?:.*? It says: “(.*)”)?/s) ||
      [];
  if (!code) return tr(text);
  const plain = tr`The speech service answered with an error (HTTP ${code}). Check the address, the key and the model.`;
  return said ? tr`${plain} It says: “${said}”` : plain;
}
// Does the service take a recording? Silence is enough to find out.
const probe = (config: VoiceRequest) =>
  send(
    { ...config, op: "voice", test: true },
    invoke ? undefined : wav([new Float32Array(16000)], 16000),
  );
export const voiceIO = { start, lacks, send, explain, probe };
