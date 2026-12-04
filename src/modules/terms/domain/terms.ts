/**
 * Termos e Condições do VN INVOICE (D-23, decidido pelo responsável a 03/11/2026). Puro, sem I/O.
 * Aceitação obrigatória ao abrir conta e sempre que a versão mudar; cada aceitação guarda a versão que a
 * pessoa viu. O texto descreve as regras comerciais já decididas (doc. 04) e espera pela revisão do jurista
 * (J-13): não afirma bases legais nem certificações.
 */

/** Muda sempre que o texto abaixo mudar; a versão nova pede nova aceitação a todas as pessoas. */
export const TERMS_VERSION = "2026-12-04";

export const TERMS_UPDATED_AT = "4 de Dezembro de 2026";

/** Frase da caixa do registo (e da página de aceitação). */
export const TERMS_CHECKBOX = "Li e aceito os Termos e Condições.";

export const TERMS_REQUIRED = "Para criar a conta, tem de aceitar os Termos e Condições.";

export type TermsSection = { title: string; paragraphs: readonly string[] };

export const TERMS_SECTIONS: readonly TermsSection[] = [
  {
    title: "O nosso compromisso e o seu",
    paragraphs: [
      "A missão do VN INVOICE é ter o serviço sempre disponível para a sua empresa. Em troca, a empresa compromete-se a manter a subscrição paga dentro do prazo, para não condicionar a sua actividade no sistema.",
      "O VN INVOICE ainda não está certificado nem homologado pela AGT.",
    ],
  },
  {
    title: "Período de experiência",
    paragraphs: [
      "Cada empresa nova tem 30 dias de experiência, sem pagar, com os limites do plano Pro. Os 30 dias contam desde a criação da empresa e não recomeçam.",
      "Há um período de experiência por NIF: se o NIF já teve experiência noutra empresa, a nova começa sem ela.",
      "Pode pagar um plano durante a experiência. Nesse caso o plano entra em vigor logo que o pagamento chega e a experiência termina nesse momento; os dias que faltavam não passam para o plano.",
    ],
  },
  {
    title: "Planos, preços e mudanças de plano",
    paragraphs: [
      "O preço de um pedido é o do dia em que o faz e fica guardado no pedido.",
      "Passar para um plano maior, ou para mais meses no mesmo plano, é imediato: os dias que faltam do plano actual convertem-se em desconto no novo, que começa com a duração completa quando o pagamento chega.",
      "Passar para um plano menor, ou para menos meses, acontece na renovação: o novo plano começa quando o actual termina. Ninguém sai da equipa, mas só pode convidar alguém quando houver lugar no novo plano, e se o mês já passou do novo limite de documentos, volta a emitir no mês seguinte.",
      "Os códigos promocionais dão 10, 15, 25 ou 30% de desconto, não se juntam a outros descontos e não servem para o Enterprise.",
    ],
  },
  {
    title: "Pagamento",
    paragraphs: [
      "Os planos pagam-se por referência (entidade e referência) no Multicaixa Express, num ATM ou no internet banking. Não há pagamentos por transferência nem envio de comprovativos.",
      "A referência é gerada quando escolhe o plano e vale 24 horas. Depois disso expira, e o pedido com ela; para pagar mais tarde, escolha o plano outra vez.",
      "A subscrição activa-se sozinha assim que a EasyPay confirma o pagamento. Ninguém confirma pagamentos à mão. Todos os descontos do mês aparecem na factura da subscrição desse mês.",
      "Não há débito automático nem reembolsos automáticos. Cancelar a renovação mantém o acesso até ao fim do período pago.",
    ],
  },
  {
    title: "Renovação e conta pausada",
    paragraphs: [
      "Avisamos antes do fim do período pago, por email e na aplicação. Não há prazo extra depois do fim: se a subscrição não for renovada até lá, a conta fica pausada nesse momento.",
      "Renove com tempo. A referência de uma renovação deixa de valer quando o período pago termina, mesmo que ainda não tenham passado as 24 horas.",
      "O período de experiência não se prolonga. Se a subscrição não for paga nesse prazo, ou se a experiência terminar sem um plano pago, a conta da empresa fica pausada até ser regularizada. Com a conta pausada pára tudo o que é da empresa: emitir, anular, registar pagamentos, enviar, consultar, descarregar e exportar documentos e relatórios, clientes, artigos, configurações e utilizadores.",
      "A única forma de regularizar é pagar um plano. Assim que o pagamento chega, a conta volta a funcionar.",
      "Com a conta pausada, os dados ficam guardados e nada é apagado. A conta pessoal de cada pessoa (senha, verificação em dois passos, autorizações de comunicação e sair) continua disponível.",
    ],
  },
  {
    title: "Conta suspensa",
    paragraphs: [
      "A nossa equipa pode suspender a conta de uma empresa por motivos que não são o pagamento, por exemplo para uma verificação. A conta suspensa fica parada como a conta pausada, mesmo com a subscrição paga, até a verificação terminar e a equipa decidir.",
      "Com a conta suspensa, os dados ficam guardados e nada é apagado. Para saber mais, fale connosco.",
    ],
  },
  {
    title: "Alterações a estes termos",
    paragraphs: [
      "Quando estes termos mudarem, pedimos-lhe que leia e aceite a versão nova antes de continuar a usar o VN INVOICE.",
    ],
  },
];
