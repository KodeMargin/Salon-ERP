import { cn } from "cn";

const initials = (s: string) => s.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** A round profile photo, or the name's initials when there isn't one. Size it with className (default size-8). */
export function Avatar({ src, name, className }: { src?: string | null; name: string; className?: string }) {
  return src
    // eslint-disable-next-line @next/next/no-img-element -- an upload (/api/logo) or any https host
    ? <img src={src} alt="" className={cn("size-8 shrink-0 rounded-full object-cover", className)} />
    : <span aria-hidden className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-xs font-medium text-foreground", className)}>{initials(name)}</span>;
}
