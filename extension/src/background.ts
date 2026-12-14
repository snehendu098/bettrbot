import { CLIENT_ORIGIN, CLIENT_URL, SERVER_URL } from "./config";
import type { ApiResponse, Msg, Status } from "./types";

// Token hand-off from the bettr web app (/extension-connect). externally_connectable limits who can
// reach us; the origin check is defence in depth. The token never leaves this worker.
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (sender.origin !== CLIENT_ORIGIN || typeof msg?.token !== "string" || !msg.token || msg.token.length > 8192) {
    sendResponse({ ok: false });
    return;
  }
  chrome.storage.session.set({ token: msg.token, needsReconnect: false }).then(() => {
    chrome.action.setBadgeText({ text: "" });
    sendResponse({ ok: true });
  });
  return true;
});

chrome.runtime.onMessage.addListener((msg: Msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  handle(msg).then(sendResponse);
  return true;
});

async function handle(msg: Msg): Promise<unknown> {
  switch (msg.type) {
    case "api":
      return api(msg);
    case "status":
      return status();
    case "disconnect":
      await chrome.storage.session.remove("token");
      return status();
    case "connect":
      await chrome.tabs.create({ url: `${CLIENT_URL}/extension-connect` });
      return null;
    case "open":
      // Only our own app or X intents; content scripts can't open arbitrary URLs through us.
      if (msg.url.startsWith(`${CLIENT_URL}/`) || msg.url === CLIENT_URL || msg.url.startsWith("https://x.com/intent/"))
        await chrome.tabs.create({ url: msg.url });
      return null;
  }
}

async function status(): Promise<Status> {
  const { token, needsReconnect } = await chrome.storage.session.get(["token", "needsReconnect"]);
  return { connected: Boolean(token), needsReconnect: Boolean(needsReconnect) };
}

// Read-only routes the content script may call. The extension never trades.
const ALLOWED = [/^\/tokens\/search\?/, /^\/perps\/markets$/, /^\/holdings$/, /^\/predict\/search\?/, /^\/preview$/, /^\/copy\?/];
const inflight = new Map<string, AbortController>();

async function api({ path, method = "GET", body, key }: Extract<Msg, { type: "api" }>): Promise<ApiResponse<unknown>> {
  if (!ALLOWED.some((r) => r.test(path)) || (method === "POST" && path !== "/preview")) return { ok: false, error: "network" };
  const { token } = await chrome.storage.session.get("token");
  if (!token) return { ok: false, error: "disconnected" };

  // A newer request with the same key (e.g. the next preview) cancels the previous one.
  const controller = new AbortController();
  if (key) {
    inflight.get(key)?.abort();
    inflight.set(key, controller);
  }
  try {
    const res = await fetch(`${SERVER_URL}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (res.status === 401) {
      await chrome.storage.session.remove("token");
      await chrome.storage.session.set({ needsReconnect: true });
      chrome.action.setBadgeText({ text: "!" });
      chrome.action.setBadgeBackgroundColor({ color: "#f4212e" });
      return { ok: false, error: "unauthorized" };
    }
    if (!res.ok) return { ok: false, error: "network" };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, error: controller.signal.aborted ? "aborted" : "network" };
  } finally {
    if (key && inflight.get(key) === controller) inflight.delete(key);
  }
}
