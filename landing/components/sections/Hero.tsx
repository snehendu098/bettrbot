import Image from "next/image";
import { APP_URL, BOT_HANDLE, docs } from "@/content/links";
import { VENUES } from "@/content/venues";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import Topography from "../Topography";
import { VenueLink } from "../ui/VenueLink";
import s from "./Hero.module.css";

const LOGO_ROW = Object.values(VENUES);

export function Hero() {
  return (
    <>
      <section className={s.hero}>
        <div className={s.backdrop} aria-hidden>
          <Topography color="#8a8a8a" lineCount={22} lineWidth={1.2} elevation={1} foreground={0.2} tilt={32} speed={0.25} glow={0.6} depthOfField={0.4} fog={0.35} opacity={0.55} hoverEffect="lift" clickEffect="pulse" />
        </div>
        <div className={s.text}>
          <h1 className={`${s.h1} ${shared.center}`}>
            Trade on Solana from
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
