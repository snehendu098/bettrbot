import { CLIENT_ORIGIN, CLIENT_URL, SERVER_URL } from "./config";
import type { Market, Msg, SearchResponse, Status } from "./types";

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
    case "search":
      return search(msg.q);
    case "status":
      return status();
    case "disconnect":
      await chrome.storage.session.remove("token");
      return status();
    case "connect":
      await chrome.tabs.create({ url: `${CLIENT_URL}/extension-connect` });
      return null;
  }
}

async function status(): Promise<Status> {
  const { token, needsReconnect } = await chrome.storage.session.get(["token", "needsReconnect"]);
  return { connected: Boolean(token), needsReconnect: Boolean(needsReconnect) };
}

async function search(q: string): Promise<SearchResponse> {
  const { token } = await chrome.storage.session.get("token");
  if (!token) return { ok: false, error: "disconnected" };

  try {
    const res = await fetch(`${SERVER_URL}/predict/search?q=${encodeURIComponent(q)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      await chrome.storage.session.remove("token");
      await chrome.storage.session.set({ needsReconnect: true });
      chrome.action.setBadgeText({ text: "!" });
      chrome.action.setBadgeBackgroundColor({ color: "#dc2626" });
      return { ok: false, error: "unauthorized" };
    }
    if (!res.ok) return { ok: false, error: "network" };
    const data: unknown = await res.json();
    return { ok: true, markets: Array.isArray(data) ? data.filter(isMarket).slice(0, 10) : [] };
  } catch {
    return { ok: false, error: "network" };
  }
}

// Server data is rendered on x.com: only accept well-formed rows.
const isMarket = (m: unknown): m is Market => {
  const r = m as Record<string, unknown>;
  return (
    typeof r === "object" &&
    r !== null &&
    typeof r.code === "string" &&
    /^[0-9A-HJKMNP-TV-Z]{4}$/.test(r.code) &&
    typeof r.title === "string" &&
    typeof r.event_title === "string" &&
    typeof r.yes_price === "number" &&
    typeof r.no_price === "number" &&
    typeof r.closes_at === "string"
  );
};
