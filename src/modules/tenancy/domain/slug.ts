/**
 * Identificador da empresa usado pelo plugin `organization` (único). Não é mostrado ao cliente
 * nem serve para resolver a empresa activa, que vem sempre da sessão.
 */
export function companySlug(name: string, random: () => string = randomSuffix): string {
  const base = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return `${base || "empresa"}-${random()}`;
}

function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 6);
}
