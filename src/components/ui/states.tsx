import type { ReactNode } from "react";
import { AlertTriangle, Construction, Inbox, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

function StateShell({
  icon,
  title,
  description,
  action,
  className,
  role,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: "status" | "alert";
}) {
  return (
    <div role={role} className={cn("flex flex-col items-center gap-3 px-4 py-10 text-center", className)}>
      <div aria-hidden className="flex size-12 items-center justify-center rounded-control glass-subtle text-primary">
        {icon}
      </div>
      <div className="max-w-md">
        <p className="font-display text-sm font-bold text-ink">{title}</p>
        {description && <div className="mt-1 text-xs leading-relaxed text-ink-subtle">{description}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState(props: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return <StateShell icon={props.icon ?? <Inbox className="size-5" />} {...props} />;
}

export function LoadingState({ label = "A carregar…", className }: { label?: string; className?: string }) {
  return (
    <StateShell role="status" className={className} icon={<Loader2 className="size-5 animate-spin" />} title={label} />
  );
}

export function ErrorState(props: { title?: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <StateShell
      role="alert"
      icon={<AlertTriangle className="size-5 text-danger" />}
      title={props.title ?? "Ocorreu um erro"}
      description={props.description}
      action={props.action}
      className={props.className}
    />
  );
}

/** Módulo ainda não implementado: diz a verdade em vez de simular funcionalidade. */
export function InDevelopmentState({ phase, description }: { phase: string; description?: ReactNode }) {
  return (
    <StateShell
      icon={<Construction className="size-5" />}
      title="Funcionalidade em desenvolvimento"
      description={
        <>
          {description}
          <span className="mt-2 block font-semibold text-ink-muted">Prevista para a {phase}.</span>
        </>
      }
    />
  );
}
