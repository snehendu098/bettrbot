import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { BOT } from "./parse";
import type { Msg, Status, XTheme } from "./types";
import { Badge, Button } from "./ui/components";
import { ThemeRoot } from "./ui/mount";

declare const __CSS__: string;

const sheet = new CSSStyleSheet();
sheet.replaceSync(__CSS__);
document.adoptedStyleSheets = [sheet];

const send = <T,>(msg: Msg) => chrome.runtime.sendMessage(msg) as Promise<T>;
const systemTheme = (): XTheme => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

const COMMANDS = [
  ["s b BONK 0.1", "buy with SOL"],
  ["p l SOL 10 5x", "perp long"],
  ["m y bitcoin…", "pick a market"],
];

function Popup() {
  const [status, setStatus] = useState<Status | null>(null);
  const [theme, setTheme] = useState<XTheme>(systemTheme);

  useEffect(() => {
    chrome.storage.local.get("theme").then(({ theme }) => theme && setTheme(theme as XTheme));
    const refresh = () => send<Status>({ type: "status" }).then(setStatus);
    refresh();
    chrome.storage.session.onChanged.addListener(refresh); // token arriving while open
    return () => chrome.storage.session.onChanged.removeListener(refresh);
  }, []);

  const label = !status ? "Checking…" : status.connected ? "Connected" : status.needsReconnect ? "Session expired" : "Not connected";
  const dot = status?.connected ? "bg-success" : status?.needsReconnect ? "bg-destructive" : "bg-muted-foreground";

  return (
    <ThemeRoot theme={theme} className="flex w-[320px] flex-col gap-4 bg-background p-5 text-[15px]">
      <header className="flex items-center gap-2">
        <img src="icon-48.png" alt="" className="size-7 rounded-lg" />
        <span className="text-xl font-extrabold tracking-tight">bettr</span>
      </header>

      <div className="flex items-center gap-2 rounded-card bg-muted px-4 py-3 font-bold" role="status">
        <span className={`size-2 rounded-full ${dot}`} />
        {label}
      </div>

      <div className="flex flex-col gap-2 text-[14px] text-muted-foreground">
        <p>
          Type <span className="font-bold text-primary">@{BOT}</span> in any post. bettr suggests tokens, perps and markets, and previews the bot’s reply before you post.
        </p>
        <ul className="flex flex-col gap-1.5">
          {COMMANDS.map(([cmd, what]) => (
            <li key={cmd} className="flex items-center justify-between">
              <Badge>{cmd}</Badge>
              <span className="text-[13px]">{what}</span>
            </li>
          ))}
        </ul>
      </div>

      {status && !status.connected && (
        <Button
          onClick={async () => {
            await send({ type: "connect" });
            window.close();
          }}
        >
          {status.needsReconnect ? "Reconnect" : "Connect bettr"}
        </Button>
      )}
      {status?.connected && (
        <Button variant="ghost" size="sm" onClick={async () => setStatus(await send<Status>({ type: "disconnect" }))}>
          Disconnect
        </Button>
      )}
    </ThemeRoot>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
