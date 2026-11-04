/**
 * Plugin de 2FA da equipa com a tabela própria (`platform_two_factors`).
 *
 * Porque não `twoFactor({ schema: { twoFactor: { modelName } } })` nem `twoFactorTable`: no Better Auth 1.7.15 essas
 * opções passam por `mergeSchema`, que altera o objecto de esquema partilhado por todas as instâncias do plugin
 * (node_modules/better-auth/dist/db/schema.mjs, `schema[table].modelName = …`). A área de cliente passaria a ler e a
 * escrever o 2FA na tabela da equipa. Aqui o plugin é criado sem essas opções (nada partilhado muda) e recebe uma
 * cópia própria do esquema, só com o nome da tabela trocado. Coberto por tests/platform-admin/two-factor-plugin.test.ts.
 */
import { twoFactor, type TwoFactorOptions } from "better-auth/plugins/two-factor";

export const PLATFORM_TWO_FACTOR_MODEL = "platformTwoFactor";

export function isolatedTwoFactor(options: Omit<TwoFactorOptions, "schema" | "twoFactorTable">, modelName: string) {
  const plugin = twoFactor(options);
  return {
    ...plugin,
    schema: { ...plugin.schema, twoFactor: { ...plugin.schema.twoFactor, modelName } },
  } as typeof plugin;
}
