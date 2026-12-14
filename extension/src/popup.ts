import type { Msg, Status } from "./types";

const $ = (id: string) => document.getElementById(id)!;
const send = <T>(msg: Msg) => chrome.runtime.sendMessage(msg) as Promise<T>;

function render(s: Status) {
  const state = s.connected ? "on" : s.needsReconnect ? "warn" : "";
  $("status").className = `status ${state}`;
  $("label").textContent = s.connected ? "Connected" : s.needsReconnect ? "Session expired" : "Not connected";
  const primary = $("primary");
  primary.hidden = s.connected;
  primary.textContent = s.needsReconnect ? "Reconnect" : "Connect bettr";
  $("secondary").hidden = !s.connected;
}

$("primary").addEventListener("click", async () => {
  await send({ type: "connect" });
  window.close();
});
$("secondary").addEventListener("click", async () => render(await send<Status>({ type: "disconnect" })));

send<Status>({ type: "status" }).then(render);
// Reflect a token arriving while the popup is open.
chrome.storage.session.onChanged.addListener(() => send<Status>({ type: "status" }).then(render));
