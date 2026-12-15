import Image from "next/image";
import { APP_URL, BOT_HANDLE, docs } from "@/content/links";
import { VENUES } from "@/content/venues";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import Topography from "../art/Topography";
import { InteractiveHoverButton } from "../ui/interactive-hover-button";
import { VenueLink } from "../ui/VenueLink";
import ShinyText from "../ui/ShinyText";
import { XMark } from "../ui/XMark";
import { TextAnimate } from "../ui/text-animate";
import s from "./Hero.module.css";

const LOGO_ROW = Object.values(VENUES);

/** Solana's official wordmark: gradient mark plus the SOLANA lettering. */
const SOLANA_LOGO = <Image src="/brand/solana-wordmark.png" alt="Solana" width={2584} height={384} className={s.wordmark} />;


export function Hero() {
  return (
    <>
      <section className={s.hero}>
        <div className={s.backdrop} aria-hidden>
          <Topography color="#8a8a8a" lineCount={22} lineWidth={1.2} elevation={1} foreground={0.2} tilt={32} speed={0.25} glow={0.6} depthOfField={0.4} fog={0.35} opacity={0.55} hoverEffect="lift" clickEffect="pulse" />
        </div>
        <div className={s.text}>
          <h1 className={`${s.h1} ${shared.center}`}>
            <span className={s.line}>
              <ShinyText className={s.shiny} color="#d6d6d6" shineColor="#ffffff" speed={3} delay={2}>
                Trade on {SOLANA_LOGO}
              </ShinyText>
            </span>
            <span className={`${s.line} ${s.dim}`}>
              <ShinyText className={s.shiny} color="rgba(255,255,255,0.62)" shineColor="#ffffff" speed={3} delay={2}>
                from your <XMark className={s.xMark} role="img" aria-label="X" /> timeline
              </ShinyText>
            </span>
          </h1>
          <a className={s.powered} href={VENUES.coingecko.url} {...external}>
            Powered by
            {/* official CoinGecko logo, unmodified */}
            <Image src="/brand/coingecko-dark.svg" alt="CoinGecko" width={110} height={24} />
          </a>
          <TextAnimate as="p" className={`${shared.sub} ${shared.center} ${s.lead}`} by="line" animation="blurInUp" delay={0.2} once>
            {`Tag @${BOT_HANDLE} in a post with a short command.\nbettr trades from your own wallet, inside your limits.`}
          </TextAnimate>
          <div className={shared.buttons}>
            <a className={shared.pillLight} href={APP_URL} {...external}>Open the app</a>
            <InteractiveHoverButton href={docs()} {...external}>Read the docs</InteractiveHoverButton>
          </div>
        </div>
        <div className={s.console}>
          <Image
            src="/app-portfolio.png"
            alt="bettr portfolio: total balance with a PnL chart, deposit, withdraw, swap and trade-on-X actions, spot positions and recent activity"
            width={2036}
            height={1351}
            sizes="(max-width: 1320px) 80vw, 1050px"
            loading="eager"
            className={s.consoleImg}
          />
        </div>
      </section>
      <div className={s.logos} id="venues">
        {/* the row runs twice so the loop is seamless; the copy is hidden from screen readers and tab order */}
        <div className={s.track}>
          {[0, 1].map((copy) => (
            <ul key={copy} className={s.set} aria-hidden={copy === 1 || undefined} inert={copy === 1 || undefined}>
              {LOGO_ROW.map((venue) => (
                <li key={venue.name}>
                  <VenueLink venue={venue} />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </>
  );
}
