import type { ApiError, ApiResponse, Msg } from "./types";

export type Result<T> = ApiResponse<T> | { ok: false; error: "orphaned" };
export type CallError = ApiError | "orphaned";

/** Background-proxied call (the token lives only in the worker). */
export async function call<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown; key?: string } = {}): Promise<Result<T>> {
  try {
    return (await chrome.runtime.sendMessage({ type: "api", path, ...init } satisfies Msg)) as ApiResponse<T>;
  } catch {
    // The extension was reloaded after this tab loaded; this script can no longer reach it.
    return { ok: false, error: "orphaned" };
  }
}

export const send = (msg: Msg) => chrome.runtime.sendMessage(msg).catch(() => {});

export const errorText: Record<CallError, string> = {
  disconnected: "Connect bettr to use autocomplete and previews.",
  unauthorized: "Your bettr session expired.",
  network: "Couldn’t reach bettr. Try again in a moment.",
  aborted: "",
  orphaned: "bettr was updated. Reload this page.",
};
