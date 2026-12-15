import Image from "next/image";
import { docs } from "@/content/links";
import { MARKETS } from "@/content/markets";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { SolanaMark } from "../art/SolanaMark";
import s from "./Markets.module.css";

export function Markets() {
  return (
    <section className={s.markets}>
      <div className={s.text}>
        <h2 className={shared.h2}>Trade any Solana token</h2>
        <p className={shared.sub}>
          Majors to fresh memecoins, by ticker or mint,
          <br />
          plus perps on the coins Phoenix and Pacifica list.
        </p>
        <div className={shared.buttons} style={{ marginTop: 20 }}>
          <a className={shared.pillLight} href={docs("grammar")} {...external}>See every command</a>
        </div>
      </div>
      <div className={s.list}>
        {MARKETS.map((m) => (
          <div key={m.name}>
            <Image className={s.token} src={m.logo} alt={`${m.name} logo`} width={18} height={18} />
            <span>{m.name}</span>
            {m.tag ? <span className={s.tag}>{m.tag} ⌃</span> : <span className={s.spacer} />}
          </div>
        ))}
        <div className={s.soon}>
          <span className={s.flag} /> and the long tail…
        </div>
      </div>
      <div className={s.mark}>
        <SolanaMark width={600} />
      </div>
    </section>
  );
}
