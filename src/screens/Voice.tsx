// "Talk to your company" (PRD 984): press, speak, press again. The words go
// into the box they belong to; the owner reads them before anything is sent.
import { useEffect, useRef, useState } from "react";
import { backend } from "../backend";
import { Icon } from "../design/kit";
import { getLang, t } from "../i18n";

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

const MAX_SECONDS = 120;

function pickMime(): string {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error(t("The recording could not be read.")));
    r.readAsDataURL(blob);
  });
}

export const voiceAvailable = () => backend.kind === "desktop" && typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

export function VoiceButton({ onText, onError, label }: { onText: (text: string) => void; onError?: (why: string) => void; label?: string }) {
  const [state, setState] = useState<"idle" | "listening" | "writing">("idle");
  const [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearInterval(timer.current);
      rec.current?.stream.getTracks().forEach((tr) => tr.stop());
    },
    [],
  );

  if (!voiceAvailable()) return null;

  const fail = (why: string) => {
    setState("idle");
    onError?.(why);
  };

  const start = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return fail(t("The microphone is blocked. Allow it for Nexart HQ in your system settings."));
    }
    const mime = pickMime();
    const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      if (timer.current) window.clearInterval(timer.current);
      setState("writing");
      try {
        const blob = new Blob(chunks, { type: r.mimeType || mime || "audio/webm" });
        const text = await backend.aiTranscribe(await toBase64(blob), blob.type, getLang());
        setState("idle");
        onText(text);
      } catch (e) {
        fail(message(e));
      }
    };
    rec.current = r;
    r.start();
    setSeconds(0);
    setState("listening");
    timer.current = window.setInterval(() => {
      setSeconds((s) => {
        if (s + 1 >= MAX_SECONDS) r.state === "recording" && r.stop();
        return s + 1;
      });
    }, 1000);
  };

  const stop = () => rec.current?.state === "recording" && rec.current.stop();

  const title = state === "listening" ? t("Stop and write it") : state === "writing" ? t("Writing down what you said…") : (label ?? t("Speak instead of typing"));
  return (
    <button
      type="button"
      className={`btn btn-small voice-btn${state === "listening" ? " is-listening" : ""}`}
      aria-pressed={state === "listening"}
      disabled={state === "writing"}
      title={title}
      aria-label={title}
      onClick={() => void (state === "listening" ? stop() : start())}
    >
      <Icon name="mic" size={14} />
      {state === "listening" ? ` ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : state === "writing" ? ` ${t("Writing…")}` : ""}
    </button>
  );
}
