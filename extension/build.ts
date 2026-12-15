// Bundles the extension into dist/. Env: BETTR_SERVER_URL, BETTR_CLIENT_URL.
import { context, build } from "esbuild";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SERVER_URL = process.env.BETTR_SERVER_URL ?? "http://localhost:4000";
const CLIENT_URL = process.env.BETTR_CLIENT_URL ?? "http://localhost:3000";
const watch = process.argv.includes("--watch");

// Match patterns can't carry a port, so match the host; background.ts checks the exact origin.
const pattern = (url: string) => {
  const u = new URL(url);
  return `${u.protocol}//${u.hostname}/*`;
};

mkdirSync("dist", { recursive: true });
cpSync("public", "dist", { recursive: true });
cpSync("src/popup.html", "dist/popup.html");

// Tailwind → one CSS string, inlined into the bundles (shadow roots and the popup adopt it).
const tw = Bun.spawnSync(["bunx", "@tailwindcss/cli", "-i", "src/ui/styles.css", "-o", "dist/.tw.css", "--minify"], { stderr: "inherit" });
if (tw.exitCode !== 0) throw new Error("tailwind build failed");
const CSS = readFileSync("dist/.tw.css", "utf8");
rmSync("dist/.tw.css");

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const manifest = {
  manifest_version: 3,
  name: "bettr",
  version: pkg.version,
  description: "Autocomplete and live previews for @bettrbot0 trade posts on X.",
  // Public key pins the unpacked ID (fegjedaehcnbpaankbikadcbjhcpnfng) so the server can allowlist it.
  key: readFileSync("public-key.txt", "utf8").trim(),
  icons: { 16: "icon-16.png", 48: "icon-48.png", 128: "icon-128.png" },
  action: { default_popup: "popup.html", default_icon: { 16: "icon-16.png", 48: "icon-48.png" } },
  background: { service_worker: "background.js" },
  content_scripts: [{ matches: ["https://x.com/*", "https://twitter.com/*"], js: ["content.js"], run_at: "document_idle" }],
  permissions: ["storage"],
  host_permissions: [pattern(SERVER_URL)],
  externally_connectable: { matches: [pattern(CLIENT_URL)] },
};
writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2));

const options = {
  entryPoints: ["src/background.ts", "src/content.tsx", "src/popup.tsx"],
  jsx: "automatic" as const,
  loader: { ".png": "dataurl" as const, ".svg": "dataurl" as const }, // logos inlined, unmodified (no hotlinking)
  minify: !watch,
  outdir: "dist",
  bundle: true,
  format: "iife" as const,
  target: "chrome120",
  define: {
    __SERVER_URL__: JSON.stringify(SERVER_URL),
    __CLIENT_URL__: JSON.stringify(CLIENT_URL),
    __CSS__: JSON.stringify(CSS),
    "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production"),
  },
  logLevel: "info" as const,
};

if (watch) await (await context(options)).watch();
else await build(options);
