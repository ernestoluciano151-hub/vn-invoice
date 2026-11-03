import type { Metadata } from "next";
import { CommunicationSettings } from "@/components/account/communication-settings";
import { TwoFactorSettings } from "@/components/account/two-factor-settings";
import { PageHeader } from "@/components/layout/page-header";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { loadConsents } from "@/modules/communications/consent-store";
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
    question: "O que acontece depois de muitos códigos errados?",
    answer: "Ao fim de 5 códigos errados seguidos, a verificação fica bloqueada durante 15 minutos, para proteger a conta.",
  },
];

export default async function Page() {
  const session = await requireSession();
  const enabled = Boolean((session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled);
  return (
    <>
      <PageHeader
        title="A minha conta"
        description={`${session.user.name} · ${session.user.email}`}
        help={<FaqButton items={FAQ} />}
      />
      <div className="flex flex-col gap-5">
        <TwoFactorSettings enabled={enabled} />
        <CommunicationSettings {...await loadConsents(session.user.id)} />
      </div>
    </>
  );
}
