import { docs, EXTENSION_URL } from "@/content/links";
import { STORIES } from "@/content/stories";
import { external } from "@/lib/external";
import shared from "@/styles/shared.module.css";
import { PixelField } from "../art/PixelField";
import { TextAnimate } from "../ui/text-animate";
import s from "./Stories.module.css";

export function Stories() {
  return (
    <>
      <section className={s.head}>
        <TextAnimate as="h2" className={shared.h2} by="line" animation="blurInUp" once>
          {"No need to open another app,\njust post it"}
        </TextAnimate>
        <p className={`${shared.sub} ${s.sub}`}>
          The bettr extension autocompletes your trade post and previews it live as you type on x.com.
        </p>
        <div className={shared.buttons} style={{ marginTop: 22 }}>
          <a className={shared.pillLight} href={docs("quickstart")} {...external}>Make your first trade</a>
          <a className={shared.pillDark} href={EXTENSION_URL} {...external}>Get the extension</a>
        </div>
      </section>
      <div className={s.stories}>
        {STORIES.map((st) => (
          <div key={st.who} className={s.story} style={{ background: st.bg }}>
            <PixelField band={st.band} seed={st.stat.length * 7 + st.who.length} />
            <div className={s.storyHead}>
              <span>{st.who}</span>
              <span className={s.role}>{st.role}</span>
            </div>
            <div className={s.stat}>{st.stat}</div>
            <TextAnimate as="p" className={s.quote} by="word" animation="fadeIn" once>
              {st.body}
            </TextAnimate>
          </div>
        ))}
      </div>
    </>
  );
}
