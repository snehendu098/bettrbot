import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { type Venue, VENUES } from "@/content/venues";
import shared from "@/styles/shared.module.css";
import { Grain } from "../art/Grain";
import { Highlighter } from "../ui/highlighter";
import { XMark } from "../ui/XMark";
import { TextAnimate } from "../ui/text-animate";
import s from "./Features.module.css";

type Feature = {
  title: string;
  tag: string;
  body: ReactNode;
  photo: { src: string; alt: string };
  tint: string;
};

/** A venue name whose logo opens in front of it when the column is hovered; `order` staggers them. */
function VenueName({ venue, order }: { venue: Venue; order: number }) {
  return (
    <span className={s.venue} style={{ "--order": order } as CSSProperties}>
      <Image src={venue.logo} alt="" width={20} height={20} className={s.venueLogo} />
      {venue.name}
    </span>
  );
}

const FEATURES: Feature[] = [
  {
    title: "One post. Best route.",
    tag: "Routing",
    body: (
      <>
        Spot quotes <VenueName venue={VENUES.jupiter} order={0} />, <VenueName venue={VENUES.meteora} order={1} />,{" "}
        <VenueName venue={VENUES.orca} order={2} />, <VenueName venue={VENUES.raydium} order={3} /> and{" "}
        <VenueName venue={VENUES.pumpswap} order={4} /> from the deepest pool CoinGecko reports. Perps fill on{" "}
        <VenueName venue={VENUES.phoenix} order={5} />.
      </>
    ),
    photo: { src: "/bento/route.jpg", alt: "A car drifting onto a highway exit under a split-arrow sign" },
    tint: "#fcd116",
  },
  {
    title: "Checked, then signed.",
    tag: "Safety checks",
    body: (
      <>
        Your limits and the <VenueName venue={VENUES.coingecko} order={0} /> safety checks run before a trade reaches
        the signer. A blocked trade is never signed.
      </>
    ),
    photo: { src: "/bento/checks.jpg", alt: "A baboon in an office chair studying a monitor" },
    tint: "#14bfe6",
  },
  {
    title: "Spot, perps and DCA.",
    tag: "One handle",
    body: (
      <>
        Buy, go long or short, wait for a price, or split a buy over time, all from your <XWord /> timeline.
      </>
    ),
    photo: { src: "/bento/trade.jpg", alt: "A cat shouting at a laptop chart that just spiked green" },
    tint: "#ff1f5a",
  },
];

/** Hidden until the column is hovered: the photo washed in the column's colour, dimmed for the text. */
function Backdrop({ photo, tint, id }: Pick<Feature, "photo" | "tint"> & { id: string }) {
  return (
    <div className={s.backdrop} aria-hidden>
      <Image src={photo.src} alt="" fill sizes="(max-width: 1024px) 100vw, 440px" className={s.photo} />
      <div className={s.tint} style={{ background: tint }} />
      <div className={s.shade} />
      <Grain id={id} opacity={0.3} />
    </div>
  );
}

/** "X" as a word at rest; on hover the letter folds away and X's black app tile opens in its place. */
function XWord() {
  return (
    <span className={s.venue}>
      <span className={s.xLetter}>X</span>
      <span className={`${s.venueLogo} ${s.xTile}`} role="img" aria-label="X">
        <XMark />
      </span>
    </span>
  );
}

export function Features() {
  return (
    <section className={shared.section}>
      <div className={`${shared.center} ${s.intro}`}>
        <h2 className={`${shared.h2} ${s.heading}`}>
          <Highlighter action="highlight" color="#fcd116" isView>
            <span className={s.marked}>Trade</span>
          </Highlighter>{" "}
          from your{" "}
          <Highlighter action="underline" color="#ff1f5a" strokeWidth={2.5} isView>
            timeline
          </Highlighter>
        </h2>
      </div>
      <div className={s.panel}>
        {FEATURES.map((feature, i) => (
          <article key={feature.tag} className={s.column}>
            <Backdrop photo={feature.photo} tint={feature.tint} id={`feature-grain-${i}`} />
            <TextAnimate as="h3" className={s.title} by="word" animation="slideUp" once>
              {feature.title}
            </TextAnimate>
            <div className={s.foot}>
              <p className={s.tag}>{feature.tag}</p>
              <p className={s.body}>{feature.body}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
