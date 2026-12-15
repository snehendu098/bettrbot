import { APP_URL, BOT_HANDLE, docs, FOOTER_COLUMNS, X_URL } from "@/content/links";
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
        </div>
      </div>
    </footer>
  );
}
