import Link from "next/link";
import { cn } from "@/lib/utils";

export function ChipFiltro({ href, activo, children }: { href: string; activo: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={activo ? "page" : undefined}
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-[12.5px] font-bold transition-colors motion-reduce:transition-none",
        activo ? "bg-ink text-cream" : "bg-card text-slate-brand shadow-item"
      )}
    >
      {children}
    </Link>
  );
}
