import Image from "next/image";
import { APP_URL, BOT_HANDLE, docs } from "@/content/links";
import { VENUES } from "@/content/venues";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { VenueLink } from "../ui/VenueLink";
import s from "./Hero.module.css";

const LOGO_ROW = [VENUES.jupiter, VENUES.meteora, VENUES.raydium, VENUES.phoenix, VENUES.pacifica];

type Post = { who: string; handle: string; when: string; bot?: boolean; command?: string; reply?: string[]; link?: boolean };

/** A trade from a post, then someone copying it at half size: how bettr trades start and end. */
const THREAD: Post[] = [
  { who: "you", handle: "you", when: "2m", command: "s b BONK 0.1" },
  {
    who: "bettr",
    handle: BOT_HANDLE,
    when: "2m",
    bot: true,
    reply: ["Bought 4.1M BONK for 0.1 SOL via Jupiter.", "Passed CoinGecko checks: liquidity, pool age, holders, mint and freeze authority, honeypot."],
    link: true,
  },
  { who: "a friend", handle: "friend", when: "now", command: "copy 0.5x" },
  { who: "bettr", handle: BOT_HANDLE, when: "now", bot: true, reply: ["Bought 2M BONK for 0.05 SOL via Jupiter, from their wallet and inside their limits."], link: true },
];

function Thread() {
  return (
    <div className={s.thread} role="img" aria-label={`A post tagging @${BOT_HANDLE} to buy BONK with 0.1 SOL, the bot's reply with the fill and the CoinGecko checks, then a friend replying copy 0.5x and getting the same trade at half size`}>
      {THREAD.map((p, i) => (
        <div key={i} className={s.post}>
          <span className={p.bot ? `${s.avatar} ${s.bot}` : s.avatar} aria-hidden>
            {p.bot && <Image src="/bettr-logo.png" alt="" width={22} height={22} />}
          </span>
          <div className={s.body}>
            <div className={s.meta}>
              <b>{p.who}</b> <span>@{p.handle} · {p.when}</span>
            </div>
            {p.command && (
              <p className={s.command}>
                <span className={s.mention}>@{BOT_HANDLE}</span> {p.command}
              </p>
            )}
            {p.reply && (
              <p className={s.reply}>
                {p.reply.map((line, j) => (
                  <span key={j} className={s.line}>{line}</span>
                ))}
              </p>
            )}
            {p.link && <p className={s.tx}>View on Solscan ↗</p>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Hero() {
  return (
    <>
      <section className={s.hero}>
        <div className={s.text}>
          <h1 className={`${s.h1} ${shared.center}`}>
            Trade Solana from
            <br />
            your X timeline
          </h1>
          <p className={`${shared.sub} ${shared.center}`}>
            Tag @{BOT_HANDLE} in a post with a short command.
            <br />
            bettr trades from your own wallet, inside your limits.
          </p>
          <div className={shared.buttons}>
            <a className={shared.pillLight} href={APP_URL} {...external}>Open the app</a>
            <a className={shared.pillDark} href={docs()} {...external}>Read the docs</a>
          </div>
        </div>
        <div className={s.console}>
          <Thread />
        </div>
      </section>
      <div className={s.logos} id="venues">
        {LOGO_ROW.map((venue) => (
          <div key={venue.name}>
            <VenueLink venue={venue} />
          </div>
        ))}
      </div>
    </>
  );
}
