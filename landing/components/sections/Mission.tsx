import shared from "@/styles/shared.module.css";
import { CoinMosaic } from "../art/CoinMosaic";
import { Grain } from "../art/Grain";
import s from "./Mission.module.css";

export function Mission() {
  return (
    <section className={s.mission} id="mission">
      <div className={s.text}>
        <h2 className={shared.h2}>What&apos;s bettr?</h2>
        <p className={shared.sub} style={{ fontSize: 13.5, lineHeight: "19.5px" }}>
          <b>A trading bot for Solana that lives on X.</b>
          <br />
          Spot, perps, waiting orders, DCA and copy
          <br />
          trading from a post, with your own wallet,
          <br />
          your limits and CoinGecko safety checks.
        </p>
      </div>
      <div className={s.art}>
        <CoinMosaic />
        <Grain id="g-m" />
      </div>
    </section>
  );
}
