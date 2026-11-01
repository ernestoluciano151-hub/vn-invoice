# VN INVOICE — Preparação para integração EMIS / Multicaixa

> **Actualização 01/11/2026:** as subscrições passam a ser pagas por referência Multicaixa através da **EasyPay** (D-06), sem integração directa com a EMIS. Ver [`consolidacao/05-servicos-externos.md`](consolidacao/05-servicos-externos.md) §9. Este documento fica como histórico.

> Fase P0 · Versão 0.1
> **Estado: NÃO INTEGRADO. NÃO CERTIFICADO.**

## 1. Posição assumida

Não existe, à data deste documento, documentação técnica oficial da EMIS em nossa posse. Por isso:

- **Não** foram inventados endpoints, parâmetros, formatos de referência, entidades, chaves, assinaturas ou fluxos.
- **Não** existe qualquer código que simule uma integração e a apresente como pronta.
- **Não** é feita qualquer afirmação de conformidade ou certificação.

O que existe é uma **arquitectura preparada para receber a integração** — um encaixe, não uma implementação.

## 2. O que já fica pronto (Fase P3)

| Peça | Estado após P3 |
|---|---|
| Interface `PaymentProvider` | Definida e em uso pelo provider interno |
| `EmisProvider` | Classe esqueleto que lança `NotImplementedError` com mensagem clara |
| Endpoint de início de pagamento (`POST /api/v1/payments`) | Funcional, agnóstico do provider |
| Endpoint de callback (`POST /api/v1/payments/callbacks/:provider`) | Funcional: guarda payload bruto, deduplica por `provider_event_id`, delega validação ao provider |
| Registo de eventos (`payment_events`) | Funcional |
| Máquina de estados de pagamento | Funcional e testada |
| Activação idempotente de subscrição | Funcional e testada |
| Reconciliação e painel administrativo | Funcional |
| Camada de configuração por ambiente | `PAYMENT_PROVIDER`, `EMIS_*` declarados em `.env.example`, sem valores |
| Ambiente de testes | Provider de teste com cenários simulados, claramente marcado como teste |

Consequência prática: quando a documentação chegar, o trabalho é escrever **uma classe** e configurar variáveis — não refazer pagamentos, subscrições ou base de dados.

## 3. Preparação para o iframe

Um iframe de pagamento hospedado exige, tipicamente, três coisas do nosso lado. Todas ficam previstas:

1. **Um endpoint que inicia a sessão de pagamento no servidor** e devolve ao browser apenas o que for público (token/URL de sessão). Segredos nunca passam pelo cliente.
2. **Um contentor no frontend** para o iframe, com estados de carregamento, erro, sucesso e cancelamento, e tratamento de mensagens `postMessage` — cuja origem será validada contra o domínio oficial, a confirmar na documentação.
3. **Uma CSP que permita `frame-src` do domínio oficial.** Fica assinalado em `security.md` como alteração necessária no momento da integração.

**Regra que não se quebra:** o resultado do pagamento é decidido pela confirmação servidor-a-servidor, nunca por uma mensagem do iframe. A mensagem do browser serve para actualizar a interface; a activação depende sempre do callback validado ou da consulta de estado ao provider.

## 4. Checklist para o dia em que a documentação chegar

1. Analisar a documentação oficial na íntegra, incluindo requisitos de certificação e homologação.
2. Identificar: ambiente de testes, credenciais, endpoints, autenticação, parâmetros obrigatórios, formatos de referência, códigos de erro, política de retries.
3. Identificar o mecanismo de validação de callbacks (assinatura, IP de origem, token) e implementá-lo em `verifyCallback`.
4. Mapear os estados do provider para os nossos estados internos, documentando cada correspondência.
5. Implementar `EmisProvider` contra o ambiente de testes.
6. Escrever testes de integração com os cenários do sandbox: sucesso, falha, expiração, duplicação, valor divergente, timeout.
7. Executar o processo de homologação/certificação exigido.
8. Fazer piloto controlado com um número reduzido de transacções reais e reconciliação manual completa.
9. Só depois activar para todos os clientes.
10. Actualizar este documento com o estado real e a data.

## 5. Informação que preciso de receber

Para avançar, é necessário fornecer: documentação técnica oficial, credenciais de ambiente de testes, entidade atribuída, requisitos de certificação, contactos de suporte técnico e eventuais requisitos contratuais. Sem isto, esta fase permanece corretamente parada — e é preferível assim a um sistema que finge estar integrado.
