/**
 * NIF da empresa (puro, leve: serve no browser, no registo e no servidor). Só a forma; nenhuma regra fiscal.
 */
import { CONSUMER_FINAL_TAX_ID } from "../../customers/domain/customer-form.ts";

const TAX_ID = /^[A-Za-z0-9-]{1,50}$/; // mesmo limite do customerTaxID AGT

/** NIF da empresa como fica guardado: sem espaços à volta e em maiúsculas (a unicidade compara esta forma). */
export function normalizeCompanyTaxId(raw: string): string {
  return raw.trim().toUpperCase();
}

/** Problema do NIF da empresa, ou nulo. O mesmo no registo, ao criar a empresa e nas Configurações. */
export function companyTaxIdProblem(raw: string): string | null {
  const nif = raw.trim();
  if (!nif) return "Indique o NIF.";
  if (nif === CONSUMER_FINAL_TAX_ID || !TAX_ID.test(nif)) return "Este NIF não parece válido. Use só letras, números e hífen.";
  return null;
}
