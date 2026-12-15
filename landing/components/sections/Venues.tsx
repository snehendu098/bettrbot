import { docs } from "@/content/links";
import { VENUES } from "@/content/venues";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { VenueLink } from "../ui/VenueLink";
import s from "./Venues.module.css";

const CELLS = [VENUES.jupiter, VENUES.orca, VENUES.phoenix, VENUES.pacifica];

export function Venues() {
  return (
    <section className={s.venues}>
      <div className={s.text}>
        <h2 className={shared.h2}>Every venue, one post</h2>
        <p className={shared.sub}>
          Spot across Jupiter, Meteora, Orca, Raydium and PumpSwap.
          <br />
          Perps on Phoenix and Pacifica, best price picked.
        </p>
        <div className={shared.buttons} style={{ marginTop: 20 }}>
          <a className={shared.pillLight} href={docs("spot")} {...external}>Find out how</a>
        </div>
      </div>
      {CELLS.map((venue, i) => (
        <div key={venue.name} className={i < 2 ? `${s.cell} ${s.cellTop}` : s.cell}>
          <VenueLink venue={venue} size={30} />
        </div>
      ))}
    </section>
  );
}
