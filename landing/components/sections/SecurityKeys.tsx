import shared from "@/styles/shared.module.css";
import { Chip, Fingerprint, Vault } from "../art/KeyArt";
import s from "./SecurityKeys.module.css";

const CARDS = [
  { art: <Vault />, stat: "Your wallet", body: "Each user gets their own self-custodial Solana wallet from Privy. Trades settle from it on mainnet." },
  { art: <Fingerprint />, stat: "Scoped signer", body: "The bot signs only through a key-quorum signer you add, and only for trades within your rules." },
  { art: <Chip />, stat: "Your limits", body: "Caps per trade and per day in SOL, plus a strict, balanced or degen preset for checks and leverage." },
];

export function SecurityKeys() {
  return (
    <section className={s.keys}>
      <h2 className={`${shared.h2} ${shared.center}`}>Your wallet, your rules, on every trade</h2>
      <p className={s.sub}>
        bettr never holds your keys. A trade that would cross one of your caps is refused before
        anything is signed.
      </p>
      <div className={s.cards}>
        {CARDS.map(({ art, stat, body }) => (
          <article key={stat} className={s.card}>
            <div className={s.art}>{art}</div>
            <div className={s.stat}>{stat}</div>
            <p>{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
