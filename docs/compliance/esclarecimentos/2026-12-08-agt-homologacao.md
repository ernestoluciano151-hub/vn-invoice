# Resposta da AGT sobre a certificação em homologação e pedido de representação (08/12/2026)

> Arquivado a 08/12/2026 a partir do PDF do Gmail entregue pelo responsável e do texto enviado por ele. Resumo fiel; o original fica com o responsável. **Não é certificação nem homologação.** Mesmo fio do pedido do XSD (`2026-12-07-agt-produtores.md`).

## Resposta (08/12/2026, 08:29, de `produtores.dfe.dcrr.agt@minfin.gov.ao`)

Com cópia para `apoio.agt@minfin.gov.ao`, `dfe.dcrr.agt@minfin.gov.ao` e três técnicos da AGT.

- A empresa tem de ter um **representante legal no Portal do Contribuinte**. Se a representação estiver correcta, basta seguir os passos já indicados.
- Requisitos para pedir a certificação (iguais aos de 07/12/2026): software funcional de emissão de facturas; NIF singular ou colectivo activo, com actividade económica registada; contribuinte nacional ou estrangeiro com representante legal em Angola; Certidão de Conformidade Tributária válida.
- **A certificação faz-se no ambiente de homologação** (`https://portaldoparceiro.hml.minfin.gov.ao/`). O produtor:
  1. regista o software;
  2. executa **todos os cenários de teste** das APIs disponibilizadas;
  3. no fim, pede o acesso ao **serviço de consulta de NIF (Web Service)**, com o formulário próprio;
  4. concluídos os testes com sucesso, a AGT emite o **certificado em ambiente de homologação**.
- Para emitir facturas ou registar software, o contribuinte tem de estar cadastrado no Portal do Contribuinte «com um NIF singular» e com o tipo de representação «representante legal».
- O serviço de teste das APIs (WebService) em homologação pede-se por email para `produtores.dfe.dcrr.agt@minfin.gov.ao`.
- O Portal do Parceiro disponibiliza a documentação técnica dos serviços e APIs, os guias e manuais, as chaves e NIFs de teste e os modelos de documentos da certificação e da emissão.

**Leitura:**

- Confirma que o caminho da certificação é o portal de **homologação**. O pedido feito no portal de produção a 08/12/2026 (`docs/agt/registo-portal-parceiro.md` §9) pode ter sido antecipado; a pergunta segue no pedido abaixo.
- O NIF singular é o do representante legal que entra no portal; a empresa (NIF colectivo) é a representada. Continua por confirmar por escrito (pedido de 07/12/2026).
- A resposta não fala dos tipos de documento previstos nem do código dos recibos.

## O que se viu no portal de homologação (08/12/2026)

Com a sessão do representante legal iniciada, no navegador da aplicação e no Chrome:

- «Facturação Electrónica», «Solicitar registo de software» abre a janela «Representação Legal» com «Não existe(m) representante(s) Legal(ais)», também ao pesquisar pelo NIF 5002174308. Só há «Conta Própria».
- «Mudar Representação», no menu do perfil, mostra a mesma lista vazia.
- O Portal do Contribuinte de homologação (`quiosqueagt.hml.minfin.gov.ao/facturacao-eletronica`) responde «403 Forbidden».
- A página inicial avisa que, desde 1 de Setembro, só o Schema 2 é suportado, o arredondamento vai até 10 casas decimais e passou a existir a «Fatura de Exportação». Por confirmar na documentação técnica de homologação antes do ensaio. A documentação pública v2 foi relida a 10/12/2026 com estes três avisos em mente (`docs/agt/v2-diferencas.md` §5).

Não se usou «Conta Própria» (o software ficaria em nome pessoal, não da empresa) nem «Gerenciar Representante» (altera a conta na AGT).

## Pedido enviado (08/12/2026)

O responsável respondeu a todos no mesmo fio, para `produtores.dfe.dcrr.agt@minfin.gov.ao`, com cópia para `apoio.agt@minfin.gov.ao` e os três técnicos, **sem** `dfe.dcrr.agt@minfin.gov.ao` (recusa remetentes externos, ver 07/12/2026). Pediu:

1. **Representação legal em homologação:** activar ou sincronizar, no ambiente de homologação, a representação legal da VERSÃO DE NEGÓCIOS - COMÉRCIO GERAL E PRESTAÇÃO DE SERVIÇOS, NIF 5002174308, descrevendo a janela vazia no Portal do Parceiro e o 403 no Portal do Contribuinte de homologação (em produção a representação está correcta).
2. **Acesso ao serviço de teste das APIs (WebService)** em homologação para o «VN INVOICE» 1.0: credenciais, chaves e NIFs de teste.
3. **Pedido de produção:** se o pedido de registo submetido a 08/12/2026 no portal de produção (estado «Pendente») deve manter-se ou se o processo decorre só em homologação.

## A seguir

- Registar o software no portal de homologação com a chave de testes (`registo-portal-parceiro.md` §3), quando a representação da empresa aparecer.
- Ler a documentação de homologação antes de enviar mais perguntas técnicas; só perguntar o que lá não estiver.
- Pedidos por fazer: os 6 tipos previstos e o código dos recibos (`registo-portal-parceiro.md` §9); dúvidas técnicas P-AGT que a documentação não resolver; formulário da consulta de NIF no fim dos testes.
