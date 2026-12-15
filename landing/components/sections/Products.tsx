import { APP_URL, docs } from "@/content/links";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { Bricks } from "../art/Bricks";
import s from "./Products.module.css";

export function Products() {
  return (
    <section className={s.products}>
      <div>
        <div className={s.text}>
          <h2 className={shared.h2}>Orders & DCA</h2>
          <p className={shared.sub}>
            Wait for a price or market cap, set TP/SL on{" "}
            <br />
            what you bought, or split a buy over time.
          </p>
          <div className={shared.buttons} style={{ marginTop: 22 }}>
            <a className={shared.pillLight} href={docs("waiting-orders")} {...external}>Learn more</a>
            <a className={shared.pillDark} href={docs("dca")} {...external}>DCA commands</a>
          </div>
        </div>
        <Bricks a="#16a34a" b="#bbf7a0" seed={3} />
      </div>
      <div>
        <div className={s.text}>
          <h2 className={shared.h2}>Copy & follow</h2>
          <p className={shared.sub}>
            Reply copy to any bettr trade, or follow any{" "}
            <br />
            wallet and see its swaps and PnL.
          </p>
          <div className={shared.buttons} style={{ marginTop: 22 }}>
            <a className={shared.pillLight} href={docs("copy-trading")} {...external}>Learn more</a>
            <a className={shared.pillDark} href={`${APP_URL}/wallets`} {...external}>Look up a wallet</a>
          </div>
        </div>
        <Bricks a="#f97316" b="#f5a3f0" seed={5} />
      </div>
    </section>
  );
}
