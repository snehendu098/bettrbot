"use client";

import { usePrivy } from "@privy-io/react-auth";
import { useEffect, useRef } from "react";

import { SERVER_URL } from "@/lib/config";

/** What changed on the server; matches the `type` of each `/events` message. */
export type LiveKind = "posts" | "activity" | "holdings" | "positions";

const ALL_KINDS: LiveKind[] = ["posts", "activity", "holdings", "positions"];
const REFRESH_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;

type GetToken = () => Promise<string | null>;
type Listener = (kind: LiveKind) => void;

const listeners = new Set<Listener>();
let disconnect: (() => void) | null = null;

const emit = (kind: LiveKind) => listeners.forEach((listener) => listener(kind));

/** Refetch live views now, e.g. after a user-signed tx (the server sends no event for those). */
export const refreshLive = (kinds: LiveKind[] = ALL_KINDS) => kinds.forEach(emit);

/** Data lines of one SSE message ("data: {...}"), joined. */
function messageData(message: string): string {
  return message
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
}

async function readEvents(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const data = messageData(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (!data) continue;
      try {
        const { type } = JSON.parse(data) as { type: LiveKind };
        if (ALL_KINDS.includes(type)) emit(type);
      } catch {
        // ignore malformed messages
      }
    }
  }
}

/** One shared SSE connection; reconnects with backoff and refetches everything on reconnect. */
function connect(getToken: GetToken): () => void {
  const controller = new AbortController();
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  (async () => {
    let backoff = 1_000;
    while (!controller.signal.aborted) {
      try {
        const token = await getToken();
        if (!token) throw new Error("not logged in");
        const res = await fetch(`${SERVER_URL}/events`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
        backoff = 1_000;
        ALL_KINDS.forEach(emit); // catch up on anything missed while disconnected
        await readEvents(res.body);
      } catch {
        if (controller.signal.aborted) return;
      }
      await sleep(backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    }
  })();

  return () => controller.abort();
}

/**
 * Reruns `load` when the server reports a change of one of `kinds`, every 30 s (prices,
 * outside wallet transfers) and when the window regains focus. Runs `load` once on mount.
 */
export function useLiveRefetch(kinds: LiveKind[], load: () => Promise<void>, isEnabled = true) {
  const { getAccessToken } = usePrivy();
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  const kindsKey = kinds.join(",");

  useEffect(() => {
    if (!isEnabled) return;
    const watched = new Set(kindsKey.split(","));
    const run = () => void loadRef.current().catch(() => {});
    const listener: Listener = (kind) => watched.has(kind) && run();

    listeners.add(listener);
    if (!disconnect) disconnect = connect(getAccessToken);
    run();
    const interval = setInterval(run, REFRESH_MS);
    window.addEventListener("focus", run);

    return () => {
      listeners.delete(listener);
      clearInterval(interval);
      window.removeEventListener("focus", run);
      if (listeners.size === 0 && disconnect) {
        disconnect();
        disconnect = null;
      }
    };
  }, [kindsKey, isEnabled, getAccessToken]);
}
