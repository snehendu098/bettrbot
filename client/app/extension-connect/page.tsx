"use client";

import { usePrivy } from "@privy-io/react-auth";
import { Check, Puzzle, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { EXTENSION_ID } from "@/lib/config";

type State = "connecting" | "done" | "missing" | "error";

// chrome.runtime is only injected into pages an installed extension lists in externally_connectable.
type ChromeRuntime = {
  sendMessage: (id: string, msg: unknown, cb: (res?: { ok?: boolean }) => void) => void;
  lastError?: { message?: string };
};
const runtime = () => (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime;

const COPY: Record<State, { title: string; body: string }> = {
  connecting: { title: "Connecting…", body: "Handing your session to the bettr extension." },
  done: { title: "Extension connected", body: "You can close this tab and start typing @bettrbot0 on X." },
  missing: { title: "Extension not found", body: "Install the bettr extension in this browser, then try again." },
  error: { title: "Couldn’t connect", body: "The extension didn’t accept the session. Try again." },
};

export default function ExtensionConnect() {
  const { ready, authenticated, getAccessToken } = usePrivy();
  const [state, setState] = useState<State>("connecting");
  const sent = useRef(false);

  const connect = useCallback(async () => {
    setState("connecting");
    const rt = runtime();
    if (!rt?.sendMessage) return setState("missing");
    const token = await getAccessToken();
    if (!token) return setState("error");
    // No wallet access is handed over: only the Privy access token the API already accepts.
    rt.sendMessage(EXTENSION_ID, { token }, (res) => {
      if (rt.lastError) return setState("missing");
      setState(res?.ok ? "done" : "error");
    });
  }, [getAccessToken]);

  useEffect(() => {
    if (!ready || !authenticated || sent.current) return;
    sent.current = true;
    connect();
  }, [ready, authenticated, connect]);

  const Icon = state === "done" ? Check : state === "connecting" ? Puzzle : TriangleAlert;

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center py-20 text-center">
      <AnimatePresence mode="wait">
        <motion.span
          key={state}
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.6, opacity: 0 }}
          transition={{ type: "spring", duration: 0.4, bounce: 0.35 }}
          className={
            "grid size-16 place-items-center rounded-full " +
            (state === "done"
              ? "bg-gain/10 text-gain"
              : state === "connecting"
                ? "bg-primary text-primary-foreground"
                : "bg-destructive/10 text-destructive")
          }
        >
          <Icon className={state === "connecting" ? "size-7 animate-pulse" : "size-7"} />
        </motion.span>
      </AnimatePresence>
      <h1 className="mt-6 text-2xl font-semibold">{COPY[state].title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{COPY[state].body}</p>
      {(state === "missing" || state === "error") && (
        <Button className="mt-6 h-10 rounded-full px-5" onClick={connect}>
          Try again
        </Button>
      )}
    </div>
  );
}
