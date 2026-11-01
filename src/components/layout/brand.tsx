import Image from "next/image";
import { cn } from "@/lib/cn";

/** Ícone oficial (design-reference/brand). O logótipo horizontal não se usa: tem o selo «CERTIFIED AT». */
export function BrandMark({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/vn-invoice-icon.png"
      alt=""
      aria-hidden
      width={36}
      height={36}
      priority
      className={cn("size-9 shrink-0 drop-shadow-md", className)}
    />
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <BrandMark />
      <div className="flex min-w-0 flex-col leading-none">
        <span className="font-display text-lg font-bold tracking-tight text-ink">
          VN <span className="text-primary">INVOICE</span>
        </span>
        {!compact && (
          <span className="mt-1 truncate text-[10.5px] font-medium text-ink-subtle">Versão de Negócios Invoice</span>
        )}
      </div>
    </div>
  );
}
