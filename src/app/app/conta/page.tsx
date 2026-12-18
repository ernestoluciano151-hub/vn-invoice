import type { Metadata } from "next";
import { endpointHash } from "@/modules/communications/push/store";
import { AccountDeletion, type AccountDeletionView } from "@/components/account/account-deletion";
import { CommunicationSettings } from "@/components/account/communication-settings";
import { PushSettings } from "@/components/account/push-settings";
import { TwoFactorSettings } from "@/components/account/two-factor-settings";
import { PageHeader } from "@/components/layout/page-header";
import { FaqButton, type FaqItem } from "@/components/ui/faq-button";
import { loadConsents } from "@/modules/communications/consent-store";
import { publicPush } from "@/modules/communications/push/config";
import { pushConfig, pushStore } from "@/lib/server/push";
import { prisma } from "@/lib/server/prisma";
import { entitlementsFor } from "@/lib/server/subscriptions";
import { can, isTenantRole } from "@/modules/authorization/domain/permissions";
import { requireSession, restoreActiveTenant, type CurrentSession } from "@/modules/identity/session";
import { closedReason } from "@/modules/subscriptions/domain/entitlements";
import { openDeletionRequest } from "@/modules/tenancy/deletion-requests-store";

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
    question: "Porque deixei de receber notificações?",
    answer:
      "Às vezes o browser renova a ligação ao serviço de notificações ou retira a autorização a sites pouco visitados. Quando isso acontece, mostramos aqui um aviso. Carregue em «Activar neste dispositivo» e volta a receber. Confirme também que o sistema do computador ou do telemóvel deixa o browser mostrar notificações.",
  },
  {
    question: "Porque não consigo activar as notificações no iPhone?",
    answer:
      "No iPhone e no iPad só funcionam com o VN INVOICE no ecrã principal (iOS 16.4 ou mais recente). No Safari, carregue em Partilhar, escolha «Adicionar ao ecrã principal» e abra a app a partir desse ícone.",
  },
  {
    question: "O que acontece quando peço para eliminar a conta?",
    answer:
      "O pedido fica registado e a nossa equipa trata dele. Até lá pode cancelá-lo aqui. Só o proprietário da empresa o pode fazer, mesmo com a conta pausada. Os documentos fiscais e os registos que a lei obriga a guardar não são apagados.",
  },
  {
    question: "O que acontece depois de muitos códigos errados?",
    answer: "Ao fim de 5 códigos errados seguidos, a verificação fica bloqueada durante 15 minutos, para proteger a conta.",
  },
];

/** Eliminar conta: a empresa activa, lida no servidor; sem empresa, o cartão não aparece. */
async function deletionView(session: CurrentSession): Promise<AccountDeletionView | null> {
  const tenantId = await restoreActiveTenant(session);
  if (!tenantId) return null;
  const member = await prisma.member.findFirst({
    where: { organizationId: tenantId, userId: session.user.id },
    select: { role: true, organization: { select: { name: true } } },
  });
  if (!member || !isTenantRole(member.role)) return null;
  const [entitlements, open] = await Promise.all([entitlementsFor(tenantId), openDeletionRequest(prisma, tenantId)]);
  return {
    companyName: member.organization.name,
    isOwner: can(member.role, "subscription", "close_account"),
    paused: Boolean(closedReason(entitlements)),
    open,
  };
}

export default async function Page() {
  const session = await requireSession();
  const enabled = Boolean((session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled);
  const [pushChoices, pushDevices, pushRemovals, deletion] = await Promise.all([
    pushStore.preferences(session.user.id),
    pushStore.devices(session.user.id),
    pushStore.recentRemovals(session.user.id),
    deletionView(session),
  ]);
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
            endpointHash: endpointHash(d.endpoint),
          }))}
          removals={pushRemovals.map((r) => ({ endpointHash: r.endpointHash, reason: r.reason, createdAt: r.createdAt.toISOString() }))}
        />
        <CommunicationSettings {...await loadConsents(session.user.id)} />
        {deletion && <AccountDeletion view={deletion} />}
      </div>
    </>
  );
}
