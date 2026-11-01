/** Serviços da API de Facturação Electrónica (AGT-FE-v1). */
export type AgtService =
  | "registarFactura"
  | "obterEstado"
  | "consultarFactura"
  | "listarFacturas"
  | "solicitarSerie"
  | "listarSeries"
  | "validarDocumento";
