import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientEvent, ServerEvent } from "./wsClient";

export function useReplySpeech(events: ServerEvent[], send: (event: ClientEvent) => void, status: string) {
  const [activeReply, setActiveReply] = useState<ServerEvent | null>(null);
  const [error, setError] = useState("");
  const request = useRef<string | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);

  const stop = useCallback(() => {
    request.current = null;
    const audio = player.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      player.current = null;
    }
    setActiveReply(null);
  }, []);

  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (status !== "connected") stop();
  }, [status, stop]);

  useEffect(() => {
    const id = request.current;
    if (!id || player.current) return;
    const reply = events.find(event => event.requestId === id);
    if (!reply) return;
    if (reply.type !== "tts.audio") {
      stop();
      return;
    }
    const audio = new Audio(`data:${reply.mime};base64,${reply.base64}`);
    player.current = audio;
    const failed = () => {
      if (request.current !== id) return;
      stop();
      setError("Couldn’t play this reply. Select Speak reply to try again.");
    };
    audio.onended = () => { if (request.current === id) stop(); };
    audio.onerror = failed;
    void audio.play().catch(failed);
  }, [events, stop]);

  function speak(reply: ServerEvent) {
    stop();
    setError("");
    const requestId = crypto.randomUUID();
    request.current = requestId;
    setActiveReply(reply);
    send({ type: "tts.request", requestId, text: String(reply.summary), language: "en-IN" });
  }
  return { activeReply, error, speak, stop };
}
