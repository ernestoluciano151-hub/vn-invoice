import type { ReactNode } from "react";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 px-1">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-[1.75rem]">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-300">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
