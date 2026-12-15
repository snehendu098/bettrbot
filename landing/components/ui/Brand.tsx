import Image from "next/image";
import s from "./Brand.module.css";

/** bettr mark with the name beside it: nav size, or large for the footer. */
export function Brand({ large = false, className = "" }: { large?: boolean; className?: string }) {
  const size = large ? 48 : 26;
  return (
    <span className={`${large ? s.large : s.brand} ${className}`}>
      <Image src="/bettr-logo.png" alt="" width={size} height={size} priority={!large} />
      <span className={s.word}>bettr</span>
    </span>
  );
}
