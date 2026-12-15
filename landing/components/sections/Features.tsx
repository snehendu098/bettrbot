import type { ReactNode } from "react";
import shared from "@/styles/shared.module.css";
import { OrderPanels, VenueHexes, VenueStack } from "../art/BentoArt";
import { Grain } from "../art/Grain";
import s from "./Features.module.css";

// Three-cell bento in the page's colour-block style: each cell carries a grained colour field with the
// art drawn over it in dark ink and frosted glass.

function SideField({ id, colors, children }: { id: string; colors: [string, string]; children: ReactNode }) {
  return (
    <div className={s.fieldSide} style={{ background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})` }}>
      <Grain id={id} opacity={0.45} />
      {children}
    </div>
  );
}

export function Features() {
  return (
    <section className={shared.section}>
      <div className={`${shared.center} ${s.intro}`}>
        <h2 className={shared.h2}>
          Perfect for trading
          <br />
          straight from the timeline
        </h2>
        <p className={shared.sub}>
          The post is the order: tag the bot, and it replies in the
          <br />
          thread with the fill, or with the reasons it said no.
        </p>
      </div>
      <div className={s.bento}>
        <article className={`${s.card} ${s.tall}`}>
          <h3>Best route</h3>
          <p>
            Spot quotes Jupiter, Meteora, Orca, Raydium and PumpSwap, starting from the deepest pool CoinGecko
            reports. Perps take the best price across Phoenix and Pacifica.
          </p>
          <div className={s.fieldBottom} style={{ background: "linear-gradient(135deg, #fcd116, #e0a800)" }}>
            <Grain id="g-bento1" opacity={0.45} />
            <VenueStack className={s.stackArt} />
          </div>
        </article>
        <article className={`${s.card} ${s.narrow}`}>
          <h3>Checked, then signed</h3>
          <p>Your limits and the CoinGecko safety checks run before a trade reaches the signer.</p>
          <SideField id="g-bento2" colors={["#14bfe6", "#0b8fb3"]}>
            <OrderPanels className={s.art} />
          </SideField>
        </article>
        <article className={`${s.card} ${s.narrow}`}>
          <h3>Spot, perps and DCA</h3>
          <p>Buy, go long or short, wait for a price, or split a buy over time, all from one handle.</p>
          <SideField id="g-bento3" colors={["#ff1f5a", "#c8103f"]}>
            <VenueHexes className={s.art} />
          </SideField>
        </article>
      </div>
    </section>
  );
}
