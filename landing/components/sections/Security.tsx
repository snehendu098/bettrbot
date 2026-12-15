import Image from "next/image";
import { COINGECKO_API_URL } from "@/content/links";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { SolanaMark } from "../art/SolanaMark";
import s from "./Security.module.css";

export function Security() {
  return (
    <section className={s.security} id="security">
      <div className={s.arcLeft}>
        <SolanaMark width={340} />
      </div>
      <div className={s.arcRight}>
        <SolanaMark width={340} />
      </div>
      <h2 className={`${shared.h2} ${shared.center}`}>
        Checked before it&apos;s signed.
        <br />
        From post to fill.
      </h2>
      <p className={s.sub}>
        Every buy reads CoinGecko onchain data: honeypot flags, mint{" "}
        <br />
        and freeze authority, holders, liquidity, pool age and{" "}
        <br />
        smart-money signals. A blocked trade never reaches the signer.
      </p>
      <p className={s.caption}>
        Market data by{" "}
        <a className={s.cg} href={COINGECKO_API_URL} aria-label="CoinGecko API" {...external}>
          <Image src="/brand/coingecko-dark.svg" alt="CoinGecko" width={96} height={21} />
        </a>
      </p>
    </section>
  );
}
