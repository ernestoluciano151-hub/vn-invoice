/**
 * Desenho «Eco-Suave Corporativa» dos documentos (factura A4, proposta 3, e email transaccional, proposta 2;
 * aprovado pelo responsável a 03/12/2026). É a única fonte das cores e das letras do PDF A4, da pré-visualização
 * no ecrã e dos emails dos documentos, para os três ficarem iguais.
 *
 * Economia de tinta: nada de blocos escuros nem fundos cheios de cor. Fundos muito claros, texto escuro e um só
 * acento azul, usado em filetes finos. Sem dados de empresas: os do emitente chegam sempre dos dados do documento.
 */
export const DOC_COLORS = {
  /** Texto principal e valores. */
  ink: "#0f172a",
  /** Títulos de secção e texto forte secundário. */
  inkSoft: "#1e293b",
  /** Texto secundário (moradas, notas). */
  muted: "#475569",
  /** Rótulos em maiúsculas. */
  subtle: "#64748b",
  /** Indicações discretas (página, «·»). */
  faint: "#94a3b8",
  /** Divisórias entre linhas. */
  line: "#e2e8f0",
  /** Filete por baixo do título. */
  lineStrong: "#cbd5e1",
  /** Fundo dos painéis. */
  panel: "#f8fafc",
  /** Cabeçalho das tabelas e caixa do total. */
  panelStrong: "#f1f5f9",
  /** Acento azul: filete do cabeçalho da tabela, barra do total, botão do email. */
  accent: "#0052cc",
  paper: "#ffffff",
  /** «Anulada». */
  danger: "#b91c1c",
  watermarkDraft: "#eef1f5",
  watermarkCancelled: "#fde2e2",
} as const;

export type DocColor = keyof typeof DOC_COLORS;

/** Família registada no PDF (ficheiros em public/fonts/plus-jakarta-sans, licença OFL 1.1). */
export const DOC_FONT_FAMILY = "Plus Jakarta Sans";

/** Pesos com ficheiro próprio no PDF. */
export const DOC_FONT_FILES = {
  regular: "PlusJakartaSans-Regular.ttf",
  semibold: "PlusJakartaSans-SemiBold.ttf",
  bold: "PlusJakartaSans-Bold.ttf",
  italic: "PlusJakartaSans-Italic.ttf",
} as const;

/**
 * Letras do email: o Plus Jakarta Sans só aparece em quem o tiver instalado (os emails não carregam letras de fora);
 * os outros vêem Arial ou a letra do sistema.
 */
export const EMAIL_FONT_STACK = "'Plus Jakarta Sans', Inter, Arial, Helvetica, sans-serif";

/** Raio dos cantos (pt no PDF, px no ecrã e no email). */
export const DOC_RADIUS = 4;

/** Largura útil do email (px). */
export const EMAIL_WIDTH = 600;

/**
 * As mesmas cores como variáveis CSS, para a pré-visualização no ecrã usar classes como `bg-(--doc-panel)`.
 * Aplica-se no elemento de topo do papel.
 */
export function docCssVariables(): Record<`--doc-${string}`, string> {
  const vars: Record<`--doc-${string}`, string> = {};
  for (const [name, value] of Object.entries(DOC_COLORS)) {
    vars[`--doc-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = value;
  }
  return vars;
}
