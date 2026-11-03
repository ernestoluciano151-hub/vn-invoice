"use client";

import { useEffect, useState } from "react";
import { MessageCircle, ShieldCheck, Unplug } from "lucide-react";
import { GlassCard, SectionHeader } from "@/components/ui/glass-card";
import { GlassButton } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { PageHeader } from "@/components/layout/page-header";
import type { SupportIdentity } from "@/modules/support/domain/identity";
import { openChat, startChatwoot, type ChatState } from "./chatwoot";

const SUPPORT_FAQ: FaqItem[] = [
  {
    question: "Quem me responde no chat?",
    answer: "A equipa do VN INVOICE. Se ninguém estiver disponível, deixe a mensagem: a resposta fica nesta conversa quando voltar.",
  },
  {
    question: "O que a equipa vê sobre mim?",
    answer:
      "O seu nome, a empresa com que está a trabalhar e o seu papel nela. Não vê os seus documentos, clientes nem valores, a não ser que os escreva na conversa.",
  },
  {
    question: "Posso enviar a minha senha para resolverem mais depressa?",
    answer: "Não. Ninguém da equipa lhe pede a senha nem códigos de confirmação. Se alguém pedir, não responda e avise-nos.",
  },
  {
    question: "O chat não abre. E agora?",
    answer:
      "Algumas extensões que bloqueiam anúncios também bloqueiam o chat. Experimente desligá-las nesta página ou abrir noutro browser. Se continuar, tente mais tarde.",
  },
  {
    question: "Outra pessoa vai usar este computador. A conversa fica visível?",
    answer: "Quando termina a sessão, a conversa sai deste browser. A pessoa seguinte começa do zero.",
  },
];

type Chat = { baseUrl: string; websiteToken: string; identity: SupportIdentity } | null;

/** Ajuda e suporte: chat com a equipa (Chatwoot) e dúvidas frequentes. */
export function SupportCenter({ chat }: { chat: Chat }) {
  const [state, setState] = useState<ChatState>("loading");

  useEffect(() => {
    if (!chat) return;
    return startChatwoot(chat, setState);
  }, [chat]);

  return (
    <>
      <PageHeader
        title="Ajuda e suporte"
        description="Fale com a equipa do VN INVOICE sem sair da aplicação."
        help={<FaqButton items={SUPPORT_FAQ} />}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <GlassCard>
          <SectionHeader icon={<MessageCircle className="size-5" />} title="Falar com a equipa" description="Chat com a equipa do VN INVOICE" />
          {!chat ? (
            <EmptyState
              icon={<Unplug className="size-5" />}
              title="O chat ainda não está ligado"
              description="O apoio por chat ainda não foi activado nesta instalação. Quando estiver, a conversa abre aqui."
            />
          ) : state === "loading" ? (
            <LoadingState label="A ligar ao chat…" />
          ) : state === "error" ? (
            <ErrorState
              title="O chat não respondeu"
              description="Não conseguimos ligar ao chat agora. Pode ser uma extensão do browser a bloqueá-lo ou uma falha passageira. Recarregue a página ou tente mais tarde."
            />
          ) : (
            <EmptyState
              icon={<MessageCircle className="size-5" />}
              title="Estamos aqui para ajudar"
              description="Escreva a sua dúvida. A conversa fica guardada e pode continuar mais tarde, também pelo botão no canto do ecrã."
              action={
                <GlassButton variant="accent" onClick={openChat}>
                  <MessageCircle aria-hidden className="size-4" />
                  Abrir conversa
                </GlassButton>
              }
            />
          )}
        </GlassCard>
        <GlassCard>
          <SectionHeader icon={<ShieldCheck className="size-5" />} tone="cyan" title="A sua segurança" />
          <div className="mt-4 px-1 pb-2 text-sm leading-relaxed text-ink-muted sm:text-xs">
            <p>
              A equipa sabe quem está a escrever porque a sua identidade é confirmada pelo VN INVOICE. Por isso nunca lhe vamos
              pedir a senha nem códigos de confirmação.
            </p>
          </div>
        </GlassCard>
      </div>
    </>
  );
}
