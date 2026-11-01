import type { ReactNode } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { InDevelopmentState } from "@/components/ui/states";
import { PageHeader } from "./page-header";

/** Página de um módulo ainda não implementado: honesta, sem simular funcionalidade. */
export function ModulePlaceholder({
  title,
  description,
  phase,
  details,
}: {
  title: string;
  description: string;
  phase: string;
  details: ReactNode;
}) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <GlassCard>
        <InDevelopmentState phase={phase} description={details} />
      </GlassCard>
    </>
  );
}
