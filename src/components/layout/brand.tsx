import { cn } from "@/lib/cn";

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-control bg-gradient-to-br from-blue-600 via-indigo-600 to-cyan-500 p-[1.5px] shadow-md shadow-blue-500/25",
        className,
      )}
    >
      <div className="flex size-full items-center justify-center rounded-[14px] bg-white/92">
        <span className="font-display text-[11px] font-extrabold tracking-tight text-primary">VN</span>
      </div>
    </div>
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
