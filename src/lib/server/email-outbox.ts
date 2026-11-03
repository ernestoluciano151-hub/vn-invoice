import { createEmailOutbox } from "@/modules/communications/email/outbox";
import { createEmailSender, loadEmailConfig } from "@/modules/communications/email/sender";
import { prisma } from "./prisma";

/** Fila única do servidor: o Better Auth escreve aqui e o processador (instrumentation.ts) repete as falhas. */
export const emailOutbox = createEmailOutbox(prisma, createEmailSender(loadEmailConfig(process.env)));
