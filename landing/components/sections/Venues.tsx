import { docs } from "@/content/links";
import { VENUES } from "@/content/venues";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { VenueLink } from "../ui/VenueLink";
import FoldText from "../ui/FoldText";
import { TextAnimate } from "../ui/text-animate";
import s from "./Venues.module.css";

/** FoldText sets its own tight type; keep the section heading's. */
const HEADING_TYPE = { letterSpacing: "inherit", lineHeight: "inherit" };

const CELLS = [VENUES.jupiter, VENUES.orca, VENUES.meteora, VENUES.phoenix, VENUES.pumpswap, VENUES.coingecko];

export function Venues() {
  return (
    <section className={s.venues}>
      <div className={s.text}>
        <h2 className={shared.h2}>
          <FoldText text="Every venue, one post" trigger="scroll" fontSize="inherit" fontWeight="inherit" style={HEADING_TYPE} />
        </h2>
        <TextAnimate as="p" className={shared.sub} by="line" animation="blurInUp" delay={0.4} once>
          {"Spot across Jupiter, Meteora, Orca, Raydium and PumpSwap.\nPerps on Phoenix, with TP, SL and trailing stops."}
        </TextAnimate>
        <div className={shared.buttons} style={{ marginTop: 20 }}>
          <a className={shared.pillLight} href={docs("spot")} {...external}>Find out how</a>
        </div>
      </div>
      {CELLS.map((venue, i) => (
        <div key={venue.name} className={i < 4 ? `${s.cell} ${s.cellTop}` : s.cell}>
          <VenueLink venue={venue} size={30} />
        </div>
      ))}
    </section>
  );
}
