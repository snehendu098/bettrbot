// "Reply with this trade" on @bettrbot0 receipts: opens X's composer prefilled with the same command.
// It only drafts a reply; the user edits and posts it themselves.
import { Repeat2 } from "lucide-react";

import { call, send } from "./api";
import { BOT } from "./parse";
import type { CopyItem } from "./types";
import { Button } from "./ui/components";
import { mount } from "./ui/mount";

declare const __CLIENT_URL__: string;

const BATCH = 20;
const pending = new Map<string, Element>();
let timer: ReturnType<typeof setTimeout> | undefined;

const isByBot = (article: Element) =>
  [...article.querySelectorAll<HTMLAnchorElement>('[data-testid="User-Name"] a[href]')].some(
    (a) => a.getAttribute("href")?.toLowerCase() === `/${BOT}`,
  );

const statusId = (article: Element) =>
  article.querySelector("a[href*='/status/'] time")?.closest("a")?.getAttribute("href")?.match(/\/status\/(\d+)/)?.[1];

function CopyButton({ item }: { item: CopyItem | null }) {
  if (!item)
    return (
      <Button variant="outline" size="xs" onClick={() => send({ type: "open", url: __CLIENT_URL__ })}>
        Get bettr
      </Button>
    );
  const text = `@${BOT} ${item.command}`;
  const url = `https://x.com/intent/post?in_reply_to=${item.reply_tweet_id}&text=${encodeURIComponent(text)}`;
  return (
    <Button size="xs" title={text} onClick={() => location.assign(url)}>
      <Repeat2 />
      Reply with this trade
    </Button>
  );
}

function inject(article: Element, item: CopyItem | null) {
  if (article.querySelector("[data-bettr-copy]")) return;
  const host = document.createElement("div");
  host.dataset.bettrCopy = "";
  host.style.cssText = "margin-top:10px;display:block;";
  // Keep clicks from reaching X's article handler (which opens the tweet).
  host.addEventListener("click", (e) => e.stopPropagation());
  const anchor = article.querySelector('[data-testid="tweetText"]');
  if (anchor) anchor.after(host);
  else article.querySelector('[role="group"]')?.before(host);
  if (host.isConnected) mount(host, <CopyButton item={item} />);
}

async function flush() {
  const batch = [...pending.entries()].slice(0, BATCH);
  batch.forEach(([id]) => pending.delete(id));
  if (pending.size) timer = setTimeout(flush, 0);
  if (!batch.length) return;

  const r = await call<CopyItem[]>(`/copy?ids=${batch.map(([id]) => id).join(",")}`);
  if (!r.ok) {
    // Not connected: invite instead. Other errors: leave the tweets alone.
    if (r.error === "disconnected" || r.error === "unauthorized") batch.forEach(([, article]) => inject(article, null));
    return;
  }
  const byId = new Map((Array.isArray(r.data) ? r.data : []).map((c) => [c.reply_tweet_id, c]));
  batch.forEach(([id, article]) => byId.has(id) && inject(article, byId.get(id)!));
}

function scan() {
  for (const article of document.querySelectorAll('article[data-testid="tweet"]:not([data-bettr-seen])')) {
    (article as HTMLElement).dataset.bettrSeen = "";
    const id = isByBot(article) && statusId(article);
    if (id) pending.set(id, article);
  }
  if (pending.size) {
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
  }
}

/** Watch the timeline (infinite scroll, thread pages) for bot receipts. */
export function watchReceipts() {
  scan();
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      scan();
    });
  }).observe(document.body, { childList: true, subtree: true });
}
