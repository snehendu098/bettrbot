export function Avatar({ name, src, size = 32 }: { name: string; src?: string | null; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" width={size} height={size} className="rounded-full" />
  ) : (
    <span
      style={{ width: size, height: size }}
      className="rounded-full bg-brand-muted text-brand grid place-items-center text-sm font-semibold"
    >
      {name[0]?.toUpperCase()}
    </span>
  );
}
