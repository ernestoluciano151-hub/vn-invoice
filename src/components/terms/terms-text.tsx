import { TERMS_SECTIONS, TERMS_UPDATED_AT } from "@/modules/terms/domain/terms";

/**
 * O texto dos Termos e Condições em vigor, igual no site, na janela do registo e na página de aceitação.
 * Dentro de uma janela, a versão já vai no cabeçalho e as secções ficam um nível abaixo do título dela.
 */
export function TermsText({ hideVersion = false }: { hideVersion?: boolean }) {
  const Heading = hideVersion ? "h3" : "h2";
  return (
    <div className="flex flex-col gap-5">
      {!hideVersion && <p className="text-xs text-ink-subtle">Versão de {TERMS_UPDATED_AT}</p>}
      {TERMS_SECTIONS.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <Heading className="font-display text-base font-bold text-ink">{section.title}</Heading>
          {section.paragraphs.map((p) => (
            <p key={p} className="text-sm leading-relaxed text-ink-muted">
              {p}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
