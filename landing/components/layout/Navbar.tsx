import { APP_URL, NAV_LINKS } from "@/content/links";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { Brand } from "../ui/Brand";
import s from "./Navbar.module.css";

export function Navbar() {
  return (
    <header className={s.nav} id="top">
      {/* a full reload on purpose: <Link> to the page you're on does nothing visible */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a className={s.home} href="/" aria-label="bettr home">
        <Brand />
      </a>
      <nav className={s.links}>
        {NAV_LINKS.map(({ label, href }) => (
          <a key={href} className={s.link} href={href}>
            {label}
          </a>
        ))}
      </nav>
      <div className={s.right}>
        <a className={shared.pillLight} href={APP_URL} {...external}>Open the app</a>
      </div>
    </header>
  );
}
