/** Junta classes condicionais. Sem dependências: suficiente enquanto não houver conflitos a resolver. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
