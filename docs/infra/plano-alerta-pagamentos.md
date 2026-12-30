# Alerta de falha nos pagamentos: análise e plano

> 30/12/2026 · **Aprovado pelo responsável a 30/12/2026** (AP-1 a AP-4) e implementado. **Em produção desde 30/12/2026** (`472ede6`). Estado em §F.

## A. Análise

### O que aconteceu
A API de cobranças da EasyPay começou a recusar os nossos pedidos (HTTP 401) entre 23 e 24/12/2026. Só se soube a 29/12/2026, quando uma renovação falhou no ecrã.

### Porque ninguém foi avisado
| Peça | O que faz hoje | O que falta |
|---|---|---|
| Conciliação diária (`payments/reconciliation-store.ts`) | Conta as cobranças «sem resposta» e fecha a volta como «Concluída» | Não avisa e não guarda o erro (o `catch` deita-o fora) |
| Gerar a referência (`app/subscription/actions.ts`) | Escreve uma linha no registo do servidor e mostra um erro ao cliente | Não avisa a equipa |
| Monitorização do backoffice (`monitoring-store.ts`) | Diz «Ligado» se houver configuração | Não sabe se a EasyPay responde |
| UptimeRobot | Vigia o site e a base | Não vê os pagamentos |

### Um email só sobre a verificação diária não chega
1. **Sem cobranças nos últimos 30 dias, a conciliação não faz nenhum pedido.** Dá zero falhas mesmo com a EasyPay em baixo. A única cobrança paga é de 03/12/2026 e sai da janela a 03/01/2027.
2. **Corre uma vez por dia.** Uma falha às 7h só se via no dia seguinte.
3. **Ler e criar são pedidos diferentes.** Uma falha só ao criar a referência, com as consultas a responder, não aparece na conciliação.

### Resultado esperado
A equipa recebe um email quando a EasyPay deixa de aceitar os pedidos, até cerca de uma hora depois, mesmo sem clientes a pagar; outro por dia enquanto durar; e um quando voltar.

## B. Análise legal e fiscal
Sem impacto fiscal: não mexe em documentos, impostos, séries nem na AGT. É uma **decisão interna de arquitectura**, não uma obrigação legal. Fontes: `docs/consolidacao/03` §3.6 (estado dos serviços externos), `05` §9 (EasyPay) e `02` (o Resend já está aprovado para alertas operacionais). Nenhuma tecnologia nova.

## C. Segurança e impacto
- **Só leitura na EasyPay.** O teste usa a consulta por identificador que a app já faz antes de cada referência, com um identificador fixo que nunca existe. Não cria cobranças nem referências.
- **Nenhum pagamento muda** por causa do alerta (D-06).
- **O email não leva** chaves, respostas da EasyPay, nomes de clientes nem valores: só a hora, o passo e o código (por exemplo, «HTTP 401»).
- **Destinatários lidos na base**, nunca no código nem no repositório.
- **Base de dados:** uma tabela nova, só de acrescento. Nada existente muda.
- **Limite:** se o servidor ou o Resend falharem, este email não sai. O servidor em baixo já é visto pelo UptimeRobot.

## D. Plano

### Como funciona
| Situação | O que acontece |
|---|---|
| Teste de hora a hora responde | Nada |
| Teste falha | Repete 10 minutos depois. Se falhar outra vez, abre a avaria e envia o email |
| Um cliente não consegue gerar a referência | Email logo, sem esperar pelo teste |
| A avaria continua | Um email por dia, às 8h de Luanda |
| O teste volta a responder | Fecha a avaria e envia «Os pagamentos voltaram a funcionar» |
| Só falhou criar a referência, com o teste a responder | Fecha quando uma referência nova sair. Ao fim de 24 horas sem novas falhas fecha sem email, porque não há prova de que ficou resolvido |

Uma avaria aberta de cada tipo, garantida na base: várias falhas seguidas dão um email, não vários.

### Texto do email (aprovado a 30/12/2026)
> **Assunto:** Os pagamentos estão a falhar
>
> A EasyPay está a recusar os nossos pedidos desde as 6h12 de 24 de Dezembro.
>
> Enquanto durar, os clientes não conseguem gerar referências para pagar um plano. Nenhum pagamento é dado como feito por engano.
>
> Erro: consulta de cobranças, HTTP 401.
>
> [Ver no backoffice]

O nome do fornecedor aparece porque o email é só para a equipa. Aos clientes não se mostra.

### Ficheiros
| # | Ficheiro | Alteração |
|---|---|---|
| 1 | `prisma/schema.prisma` e uma migração | Tabela `payment_provider_incidents`: tipo, erro resumido, início, última falha, último aviso, fim. Índice único parcial: uma aberta por tipo |
| 2 | `payments/domain/incident.ts` (novo, puro) | Quando abrir, repetir o aviso e fechar |
| 3 | `payments/incident-store.ts` (novo) | Guarda a avaria e decide quem envia |
| 4 | `payments/easypay/client.ts` | `checkAccess()`: consulta só de leitura |
| 5 | `payments/reconciliation-store.ts` | Guarda o erro resumido quando há cobranças sem resposta |
| 6 | `communications/email/` | Tipo `operations` e o modelo do email |
| 7 | `lib/server/payments.ts`, `instrumentation-node.ts`, `app/subscription/actions.ts` | Ligar o teste e a falha do cliente |
| 8 | `platform-admin/monitoring-store.ts` e página | «A recusar pedidos desde…» em vez de «Ligado» |
| 9 | Documentação | Docs 03 §3.6 e 05 §9 e este ficheiro |

### Testes
- **Unidade:** abrir só à segunda falha; falha do cliente abre logo; um aviso por dia; fecho; email sem segredos.
- **Integração:** duas falhas ao mesmo tempo dão um email; só recebe quem tem a permissão e a conta activa; nenhum pagamento muda; funciona sem cobranças.
- **e2e:** monitorização com e sem avaria; mensagem ao cliente.
- **Em produção:** se a avaria ainda durar no dia da publicação, o primeiro email é a prova real. Se já estiver resolvida, fica provado só com o fornecedor falso, e diz-se isso.

### Riscos
| Risco | Resposta |
|---|---|
| Alarmes falsos por falhas curtas | Só avisa à segunda falha seguida |
| Emails a mais | Um por dia por avaria |
| Email no spam | O aviso também fica na monitorização |
| Mais pedidos à EasyPay | 24 consultas por dia; de 10 em 10 minutos só durante uma avaria, para saber depressa quando volta |

## E. Decisões do responsável (aprovadas a 30/12/2026 como recomendado)
| # | Decisão | Recomendação |
|---|---|---|
| AP-1 | Quem recebe | Contas activas do backoffice que podem ver pagamentos (administrador e financeiro) |
| AP-2 | Frequência | Um no início, um por dia, um no fim |
| AP-3 | Mensagem ao cliente durante a avaria: «Os pagamentos estão com uma falha e já estamos a tratar dela. Não foi cobrado nada.», em vez de «Tente daqui a pouco» | Incluir |
| AP-4 | Migração da tabela nova em produção | Autorizar com a actualização da produção, depois da cópia de segurança |

**Fora deste plano:** avisar também quando a conciliação encontra diferenças entre valores; prolongar o período de clientes que não conseguiram pagar por causa da avaria (hoje a conta pausa na mesma, sem tolerância).

## F. Implementação (30/12/2026)

| Peça | Ficheiro |
|---|---|
| Tabela `payment_provider_incidents` (só aditiva) | `prisma/migrations/20261230100000_payment_provider_incidents/` |
| Regras e textos, sem I/O | `src/modules/payments/domain/incident.ts` |
| Abrir, avisar e fechar; vigia do acesso | `src/modules/payments/incident-store.ts` |
| Teste de acesso, só de leitura (`checkAccess`) | `src/modules/payments/easypay/client.ts` |
| Destinatários, email e ligação ao servidor | `src/lib/server/payments.ts`, `src/instrumentation-node.ts` (de 5 em 5 minutos vê se é hora) |
| Falha e sucesso do cliente, depois da resposta (`after`) | `src/app/app/subscription/actions.ts` |
| Estado no backoffice | Pagamentos e Monitorização; a volta da conciliação guarda e mostra o erro |

**Diferenças em relação ao plano:**
- O aviso aparece também em Pagamentos, porque o papel financeiro não vê a Monitorização. É para aí que o email leva.
- Uma cobrança criada sem referência conta como avaria da referência.
- Se o acesso voltar mas a criação de referências continuar a falhar, não sai o email «Os pagamentos voltaram a funcionar».
- O erro ao gerar a referência passou para dentro da janela do plano: como notificação, ficava desfocado por trás dela.

**Fica de fora:** uma falha só na consulta de uma cobrança (`GET /charges/{id}`), com a procura a responder, aparece na conciliação mas não envia email.

**Testes:** `tests/payments/incident.test.ts`, `tests/integration/payment-incidents.int.ts` e `e2e/payment-incident.spec.ts`. Este corre à parte (`npm run test:e2e:payments-down`), com a EasyPay apontada a um endereço local onde ninguém responde. A EasyPay real não foi contactada.

Ensaio à parte, a 30/12/2026: com o servidor a correr, uma avaria por avisar na base descartável e os intervalos encurtados, a vigia falhou o acesso ao endereço local e o email saiu pela fila para um endereço de teste.

**Primeiro alerta em produção (30/12/2026):** a vigia falhou às 9h49 e às 9h59 de Luanda (consulta de cobranças, HTTP 401) e o email saiu às 9h59. A hora de início conta desde que a vigia existe: a conciliação diária já falhava desde 24/12/2026.
