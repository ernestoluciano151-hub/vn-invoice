"""Gera docs/fiscal-engine/tax-rules-register.md a partir do resultado do workflow de investigação.
Uso: python3 -I scripts/build-tax-register.py <workflow-output.json>
Não inventa nada: só formata o que vem do ficheiro (regras, fontes, veredictos)."""
import json, sys, collections

src = sys.argv[1]
data = json.load(open(src))
d = data.get("result", data)
AREA = {
    "iva-taxas-regimes": "IVA — taxas, regimes, exigibilidade",
    "iva-isencoes": "IVA — isenções e códigos de isenção",
    "iva-cativo": "IVA cativo",
    "retencoes": "Retenções na fonte (II, IRT, IAC)",
    "imposto-selo": "Imposto do Selo",
    "regime-facturas": "Regime Jurídico das Facturas e facturação electrónica",
    "saft-ao": "SAF-T (AO)",
}
ST = {
    "confirmed": "CONFIRMADO",
    "partially_confirmed": "PARCIAL",
    "unconfirmed": "NÃO CONFIRMADO",
    "contradicted": "CONTRADITO",
    "source_unreachable": "FONTE INACESSÍVEL",
}
CL = {
    "obrigacao_legal": "Obrigação legal",
    "especificacao_tecnica_agt": "Especificação técnica AGT",
    "orientacao_administrativa": "Orientação administrativa",
    "indeterminado": "Indeterminado",
}
esc = lambda x: (x or "").replace("|", "\\|").replace("\n", " ").strip()

def status(r):
    v = r.get("verdict")
    if not v:
        return "EM ANÁLISE (sem 2.ª verificação)", "—", "sim"
    s = ST.get(v.get("status"), v.get("status"))
    if v.get("possibly_superseded"):
        s += " · possível alteração posterior"
    return s, CL.get(v.get("classification"), "—"), "sim" if v.get("needs_professional_review") else "não"

areas = d["areas"]
count = collections.Counter()
review = collections.Counter()
for a in areas:
    for r in a["rules"]:
        s, _, pr = status(r)
        count[s.split(" ·")[0]] += 1
        review[pr] += 1

out = [
    "# Registo de regras fiscais (matriz de requisitos)",
    "",
    "> Gerado por `scripts/build-tax-register.py` a partir da investigação em fontes oficiais. **Nenhuma regra está activa no sistema** por força deste registo.",
    "> **CONFIRMADO** = fonte oficial lida por um investigador e re-verificada por um revisor independente que abriu o mesmo documento. Mesmo confirmada, uma regra só é activada no Fiscal Engine após revisão profissional e o processo de `architecture.md` §4.",
    "> Muitos diplomas são PDFs digitalizados lidos por OCR: confirmar visualmente antes de activar.",
    "",
    "## Resumo",
    "",
    "| Estado | Regras |",
    "|---|---|",
    *[f"| {k} | {v} |" for k, v in sorted(count.items(), key=lambda x: -x[1])],
    f"| **Total** | **{sum(count.values())}** |",
    "",
    f"Revisão profissional necessária (segundo o verificador ou por falta de verificação): **{review['sim']}** regras.",
    "",
]
for a in areas:
    out.append(f"## {AREA.get(a['area'], a['area'])}\n")
    if not a["rules"]:
        out.append("_Sem regras extraídas nesta área._\n")
    else:
        out.append("| ID | Imposto | Descrição | Base legal | Artigo | Fonte | Publicação | Vigência | Cálculo | Âmbito / condições | Estado | Natureza | Revisão profissional | Notas / correcção do verificador |")
        out.append("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
        for r in a["rules"]:
            s, cl, pr = status(r)
            v = r.get("verdict") or {}
            note = esc(v.get("corrected_rule")) or esc(r.get("notes"))
            out.append("| " + " | ".join([
                esc(r["id"]), esc(r["tax"]), esc(r["description"]), esc(r["diploma"]), esc(r["article"]),
                f"[link]({r['source_url']})" if r.get("source_url") else "—",
                esc(r["publication_date"]), esc(r["effective_date"]), esc(r["calculation"]) or "—",
                esc(r["scope_conditions"]) or "—", s, cl, pr, note[:500],
            ]) + " |")
    off = [x for x in a.get("sources", []) if x.get("official")]
    if off:
        out.append("\n**Fontes oficiais consultadas:**\n")
        out += [f"- {'✓' if x.get('accessible') else '✗ inacessível —'} [{esc(x['title'])}]({x['url']})" for x in off]
    if a.get("open_questions"):
        out.append("\n**Questões em aberto:**\n")
        out += [f"- {esc(q)}" for q in a["open_questions"]]
    out.append("")
missing = [k for k in AREA if k not in {a["area"] for a in areas}]
if missing:
    out.append("## Áreas sem resultado\n")
    out += [f"- {AREA[k]}: investigação não concluída." for k in missing]
if d.get("critic"):
    out.append("\n## Lacunas identificadas pelo revisor de completude\n")
    out.append(d["critic"] if isinstance(d["critic"], str) else json.dumps(d["critic"], ensure_ascii=False))
open("docs/fiscal-engine/tax-rules-register.md", "w").write("\n".join(out) + "\n")
print(dict(count), "| revisão profissional:", dict(review))
