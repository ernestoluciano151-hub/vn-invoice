# 03 · Arquitectura do backoffice

> 01/11/2026 · Proposta. Implementação na Fase 6 (doc. 07). Substitui a «área do Super Admin» da P0.

## 1. Separação da área de cliente

| Aspecto | Proposta |
|---|---|
| Endereço | `admin.vninvoice.co.ao` |
| Código | Mesma aplicação Next.js, grupo de rotas próprio `src/app/(backoffice)/`, módulo `src/modules/platform-admin/`. O `proxy.ts` só serve o backoffice nesse host |
| Contas | Contas da equipa **separadas** das contas de cliente. Quem é da equipa e também cliente tem duas contas |
| Sessão | 2FA obrigatório; sessão curta (8 h, ou 30 min sem actividade); o cookie do backoffice não serve na área de cliente |
| Rede | Opcional: restringir o backoffice a IPs da empresa ou VPN (decisão posterior) |
| Guardas | `requirePlatformPermission(ctx, "…")`, separada das guardas de empresa. Uma não serve para a outra |

Porque não uma aplicação à parte: duplicaria a autenticação, os modelos e o deploy. A separação por host, contas, sessão e guardas dá o isolamento necessário com menos superfície de erro.

## 2. Papéis da equipa (RBAC, menor privilégio)

| Papel | Pode | Não pode |
|---|---|---|
| `PLATFORM_ADMIN` | Tudo o que está abaixo; gerir a equipa e os papéis; configurações globais | Editar documentos fiscais emitidos (ninguém pode); aprovar sozinho o que exige duas pessoas; marcar um pagamento como pago |
| `OPERATOR` (operações) | Ver empresas e contas; suspender e reactivar com motivo; prolongar o trial até ao limite definido | Mexer em preços, pagamentos ou equipa |
| `SUPPORT` (suporte) | Ver metadados de empresas e contas; ver o estado da subscrição; ligar ao Chatwoot; reenviar emails de verificação | Ver o conteúdo de documentos sem acesso assistido (§5); suspender; mexer em pagamentos |
| `FINANCE` (financeiro) | Ver pagamentos, referências e discrepâncias; pedir reconsulta de uma cobrança à EasyPay; anotar discrepâncias; descontos dentro do limite; exportar a conciliação | Marcar um pagamento como pago (ninguém pode); alterar planos ou preços publicados; aprovar o desconto que ele próprio propôs |
| `TECHNICAL` (técnico) | Ver indicadores do sistema, erros (Sentry), saúde dos serviços, filas e tarefas agendadas | Ver dados de clientes para além do necessário a um incidente; alterar subscrições |

Permissões em formato `recurso.acção` (ex.: `payment.recheck`). Os papéis são combinações fixas, testadas por matriz.

## 3. Áreas funcionais

### 3.1 Clientes e empresas
- **Lista** com filtros por estado (trial, activa, em atraso, expirada, suspensa, cancelada), plano, data de fim e actividade. Pesquisa por NIF, nome, email e telefone.
- **Ficha da empresa:**
  - dados de identificação, contas associadas e papéis;
  - estado de activação e de subscrição;
  - histórico de actividade: logins, documentos emitidos por mês (contagem, sem conteúdo), pagamentos e acções da equipa;
  - notas internas e etiquetas;
  - ligação à conversa no Chatwoot.
- **Sinais de duplicação:** NIF, nome, telefone ou IP parecidos com outra conta. Servem para revisão humana; não há bloqueio automático.
- **Acções** (todas com motivo e auditoria): suspender, reactivar, prolongar o trial e forçar o fim de sessões.

### 3.2 Subscrições e pagamentos
- Planos e versões de plano (doc. 04), só com permissão `plan.manage`. Uma alteração de preço cria uma **nova versão** e não toca em contratos pagos.
- Contratos por empresa, com preço, limites e condições congelados.
- Pagamentos e referências: pendentes, em verificação, confirmados, expirados, rejeitados e discrepâncias.
- **Confirmação de pagamento (D-06, decidida a 01/11/2026):**
  - **Só automática**, pela EasyPay: webhook recebido e cobrança reconsultada na API antes de activar (doc. 05 §9).
  - **Não há confirmação manual.** O backoffice não tem nenhum botão, papel ou rota para marcar um pagamento como pago.
  - **Discrepâncias** (valor diferente, pagamento sem contrato, referência expirada paga, webhook que a API não confirma) ficam numa lista para o `FINANCE` analisar. As acções possíveis são anotar, contactar o cliente e encaminhar para a EasyPay. Nenhuma delas activa uma subscrição.
  - **Reconsulta:** o `FINANCE` pode pedir uma nova consulta da cobrança à EasyPay. Se a API devolver `Success`, a activação segue o mesmo caminho automático e idempotente. Fica auditado quem pediu.
- Suspensões e reactivações, com histórico.
- Conciliação: comparação diária entre os nossos pagamentos e a lista de cobranças da EasyPay (doc. 05 §9), com exportação CSV. Inclui a comissão (`applicationFeeAmount`) de cada cobrança.

### 3.3 Utilizadores e permissões da equipa
- Convidar membros da equipa; atribuir e retirar papéis (só `PLATFORM_ADMIN`); desactivar contas.
- 2FA obrigatório antes do primeiro acesso.
- Revisão trimestral de acessos: o backoffice mostra quem tem que papel e o último acesso.

### 3.4 Gestão comercial
- Configuração de planos, versões, durações e limites.
- **Campanhas e códigos promocionais:** percentagem ou valor, validade, número máximo de utilizações, planos e durações elegíveis, só em novas aquisições (ou também em renovações, à escolha).
- **Descontos autorizados:**
  - acima do limite do papel `FINANCE`, exigem aprovação de um `PLATFORM_ADMIN`;
  - o desconto fica congelado no contrato.
- **Período de teste:** a duração vem do catálogo (30 dias). O prolongamento é individual, com motivo e um limite máximo.
- **Regras de renovação:**
  - quantos dias antes do fim se gera a referência de renovação;
  - quantos dias de tolerância.

### 3.5 Suporte
- **Estado da integração com o Chatwoot:** ligado ou desligado, último evento recebido, erros.
- Indicadores de atendimento lidos da API de relatórios do Chatwoot: conversas abertas, tempo de primeira resposta, tempo de resolução.
- **A gestão de equipas de atendimento faz-se no próprio Chatwoot.** O backoffice mostra o resumo e liga para lá, sem duplicar a funcionalidade.
- Histórico de ocorrências: incidentes registados pela equipa técnica, com impacto e resolução.

### 3.6 Monitorização
- **Indicadores do sistema:** disponibilidade, filas de email, tarefas agendadas (última execução e resultado), espaço em disco e último backup verificado.
- **Erros relevantes:** resumo dos problemas abertos no Sentry, via API.
- **Estado dos serviços externos:** último pedido bem sucedido e último erro de Resend, Turnstile, Brevo, Listmonk e Chatwoot.
- **Actividade:** registos, logins, empresas activas e documentos emitidos por dia (agregados).
- **Estatísticas de negócio** calculadas na nossa base de dados: trials activos, conversão, receita mensal recorrente e cancelamentos.

## 4. Auditoria

- Tabela `platform_audit_log`, só de acrescentar (sem `UPDATE` nem `DELETE`, garantido por permissões da base de dados).
- Cada registo guarda: quem, papel, acção, alvo, motivo obrigatório nas acções sensíveis, antes e depois (sem segredos), IP e data.
- **Acções sensíveis:**
  - suspender, reactivar e prolongar o trial;
  - aprovar ou rejeitar um pagamento;
  - criar uma versão de plano ou um desconto;
  - mudar papéis da equipa;
  - acesso assistido;
  - exportações.

## 5. Dados fiscais e acesso assistido

- **O backoffice não permite editar documentos fiscais emitidos.** Não há ecrã nem rota para isso. As correcções são do cliente, por nota de crédito.
- Por omissão, a equipa vê **metadados** (quantos documentos, de que tipo, em que estado), **não o conteúdo**.
- **Acesso assistido (D-07):**
  - o cliente autoriza na sua área, por tempo limitado (ex.: 1 h);
  - o membro do suporte vê só em leitura;
  - tudo fica auditado e visível ao cliente;
  - a personificação («entrar como») está **desligada**.
