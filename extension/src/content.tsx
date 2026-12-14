import { Composer } from "./composer";
import { watchReceipts } from "./copy";
import { watchTheme } from "./theme";
import { mount } from "./ui/mount";

watchTheme();

// One fixed, zero-size host for the composer panels; they position themselves.
const host = document.createElement("div");
host.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;";
document.documentElement.append(host);
mount(host, <Composer />);

watchReceipts();
