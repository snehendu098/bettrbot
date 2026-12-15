import { docs } from "@/content/links";
import { NOTE_BANDS, NOTES } from "@/content/notes";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { Bricks } from "../art/Bricks";
import { Grain } from "../art/Grain";
import s from "./Notes.module.css";

export function Notes() {
  return (
    <>
      <section className={s.head} id="notes">
        <h2 className={shared.h2}>
          Engineering for the moment
          <br />
          a trade can&apos;t go wrong.
        </h2>
      </section>
      <div className={s.notes}>
        {NOTES.map(({ tag, title, slug }) => (
          <a key={title} className={s.note} href={docs(slug)} {...external}>
            <div className={s.date}>{tag}</div>
            <div className={s.title}>{title}</div>
          </a>
        ))}
      </div>
      <div className={s.bands}>
        {NOTE_BANDS.map(([a, b], i) => (
          <div key={a + b} className={s.band}>
            <Bricks a={a} b={b} seed={11 + i * 4} />
            <Grain id={`g-n${a.slice(1)}${b.slice(1)}`} />
          </div>
        ))}
      </div>
    </>
  );
}
