import { APP_URL, BOT_HANDLE, docs, EXTENSION_URL, FOOTER_COLUMNS, GITHUB_URL, X_URL } from "@/content/links";
import { external } from "@/lib/external";
import { Brand } from "../ui/Brand";
import { XMark } from "../ui/XMark";
import { TextAnimate } from "../ui/text-animate";
import s from "./Footer.module.css";

export function Footer() {
  return (
    <footer className={s.footer}>
      <div className={s.row}>
        <div className={s.left}>
          <Brand large className={s.mark} />
          <TextAnimate as="p" className={s.desc} by="word" animation="fadeIn" once>
            {`Trade on Solana from your X timeline. Tag @${BOT_HANDLE} with a short command, and bettr trades from your own wallet, inside limits you set.`}
          </TextAnimate>
        </div>
        <div className={s.right} />
      </div>
      <div className={s.row}>
        <div className={s.left}>
          <h4>Get bettr</h4>
          <ul>
            <li><a href={APP_URL} {...external}>Open the app</a></li>
            <li><a href={docs()} {...external}>Read the docs</a></li>
            <li><a href={EXTENSION_URL} {...external}>Get the extension</a></li>
            <li className={s.note}>Built for Long Tail, a CoinGecko API hackathon on Solana.<br />Trading & Financial Markets track.</li>
          </ul>
        </div>
        <div className={`${s.right} ${s.cols}`}>
          {FOOTER_COLUMNS.map(({ title, links }) => (
            <div key={title}>
              <h4>{title}</h4>
              <ul>
                {links.map(({ label, href, external: isExternal }) => (
                  <li key={label}>
                    <a href={href} {...(isExternal ? external : {})}>{label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className={`${s.row} ${s.bottom}`}>
        <div className={s.left}>© 2026 bettr. All rights reserved.</div>
        <div className={`${s.right} ${s.social}`}>
          <a href={X_URL} aria-label={`@${BOT_HANDLE} on X`} {...external}>
            <XMark width={20} height={20} aria-hidden />
          </a>
          <a href={GITHUB_URL} aria-label="bettr on GitHub" {...external}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.3 4.6 18.3 5 18.3 5c.6 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.1 0 4.7-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A12 12 0 0 0 12 .3" />
            </svg>
          </a>
        </div>
      </div>
    </footer>
  );
}
