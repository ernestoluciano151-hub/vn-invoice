import type { Metadata } from "next";
import { createHash } from "node:crypto";
import { CommunicationSettings } from "@/components/account/communication-settings";
import { PushSettings } from "@/components/account/push-settings";
import { TwoFactorSettings } from "@/components/account/two-factor-settings";
import { PageHeader } from "@/components/layout/page-header";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { loadConsents } from "@/modules/communications/consent-store";
import { publicPush } from "@/modules/communications/push/config";
import { pushConfig, pushStore } from "@/lib/server/push";
import { requireSession } from "@/modules/identity/session";

export const metadata: Metadata = { title: "A minha conta" };

const FAQ: FaqItem[] = [
  {
    question: "Para que serve a verificação em dois passos?",
    answer:
      "Se alguém descobrir a sua senha, continua sem conseguir entrar, porque também precisa do código que só aparece no seu telemóvel.",
  },
  {
    question: "Que aplicação devo usar?",
    answer: "Qualquer aplicação autenticadora serve, por exemplo o Google Authenticator ou o Microsoft Authenticator. São gratuitas.",
  },
  {
    question: "E se perder o telemóvel?",
    answer:
      "Entre com um dos códigos de recuperação que guardou ao activar. Depois, aqui na conta, gere códigos novos ou volte a ligar a aplicação num telemóvel novo.",
  },
  {
    question: "Para que servem as escolhas de comunicações?",
    answer:
      "Dizem se quer receber novidades e promoções ou a newsletter. Por agora ainda não enviamos nenhum destes emails; quando começarmos, só os recebe quem os pediu.",
  },
  {
    question: "Como funcionam as notificações?",
    answer:
      "Aparecem no dispositivo mesmo com a app fechada: lembretes de facturas por terminar, dicas e, se quiser, ofertas. Nunca de noite, e as dicas e ofertas no máximo uma por dia e três por semana. Activa-as em cada dispositivo e pode desligar qualquer um aqui.",
  },
  {
    question: "Porque não consigo activar as notificações no iPhone?",
    answer:
      "No iPhone e no iPad só funcionam com o VN INVOICE no ecrã principal (iOS 16.4 ou mais recente). No Safari, carregue em Partilhar, escolha «Adicionar ao ecrã principal» e abra a app a partir desse ícone.",
  },
  {
    question: "O que acontece depois de muitos códigos errados?",
    answer: "Ao fim de 5 códigos errados seguidos, a verificação fica bloqueada durante 15 minutos, para proteger a conta.",
  },
];

export default async function Page() {
  const session = await requireSession();
  const enabled = Boolean((session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled);
  const [pushChoices, pushDevices] = await Promise.all([pushStore.preferences(session.user.id), pushStore.devices(session.user.id)]);
  return (
    <>
      <PageHeader
        title="A minha conta"
        description={`${session.user.name} · ${session.user.email}`}
        help={<FaqButton items={FAQ} />}
      />
      <div className="flex flex-col gap-5">
        <TwoFactorSettings enabled={enabled} />
        <PushSettings
          publicKey={publicPush(pushConfig)?.publicKey ?? null}
          savedChoices={pushChoices}
          // O endereço de cada dispositivo não vai para o browser, só um resumo para reconhecer este.
          devices={pushDevices.map((d) => ({
            id: d.id,
            label: d.label,
            createdAt: d.createdAt.toISOString(),
            endpointHash: createHash("sha256").update(d.endpoint).digest("hex"),
          }))}
        />
        <CommunicationSettings {...await loadConsents(session.user.id)} />
      </div>
    </>
  );
}
