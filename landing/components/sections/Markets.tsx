import Image from "next/image";
import { docs } from "@/content/links";
import { MARKETS } from "@/content/markets";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { SolanaMark } from "../art/SolanaMark";
import { TextAnimate } from "../ui/text-animate";
import s from "./Markets.module.css";

export function Markets() {
  return (
    <section className={s.markets}>
      <div className={s.text}>
        <TextAnimate as="h2" className={shared.h2} by="word" animation="blurInUp" once>
          Trade any Solana token
        </TextAnimate>
        <TextAnimate as="p" className={shared.sub} by="line" animation="blurInUp" delay={0.3} once>
          {"Majors to fresh memecoins, by ticker or mint,\nplus perps on every coin Phoenix lists."}
        </TextAnimate>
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
