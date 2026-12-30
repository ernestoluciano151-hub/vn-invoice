# Registo do software no Portal do Parceiro (AGT): o que preencher

> Criado a 05/11/2026 para o processo de certificação em curso. **Não é certificação nem homologação:** é a preparação dos formulários.
>
> **Pedido de registo enviado a 08/12/2026 no Portal do Parceiro de produção; indeferido. Novo pedido submetido e deferido a 29/12/2026; a versão 1.0 está «Pendente», por certificar.** Ver §9 e §10.
>
> **Fontes:**
> - «Portal do Parceiro, Facturação Electrónica, Guia Rápido do Utilizador» (AGT, PDF de 13 páginas, sem versão nem data), entregue pelo responsável a 05/11/2026. Os campos abaixo foram lidos nas imagens dos ecrãs do guia.
> - Documentação oficial da API, lida a 05/11/2026: `https://portaldoparceiro.minfin.gov.ao/doc-agt/faturacao-electronica/1/` (páginas «Gestão de Certificados e Chaves», «Registar Factura» e «Validar Documento»).
> - DS.120 v1.1 (06/11/2025), especificação técnica em PDF entregue a 05/11/2026 (`ds120-especificacao-tecnica.md`).
>
> Marcas: **[GUIA]** está no guia; **[DOC]** está na documentação da API; **[HIP]** é a nossa leitura, por confirmar com a AGT.

## 1. O caminho

1. **Portal do Contribuinte** (`quiosqueagt.minfin.gov.ao`): entrar com o NIF e a senha da empresa produtora, «Serviços gerais», «Facturação Electrónica», «Torne-se parceiro» [GUIA].
2. **Representantes** (opcional) [GUIA]: só se outra pessoa for fazer o registo em nome da empresa. Cada representante é registado com:
   - NIF;
   - datas de início e fim, ou «Tempo indeterminado»;
   - módulos a que tem acesso;
   - tipo de representação («Gestor» ou «Outros»).

   **Situação (05/11/2026):** o responsável já entra no Portal do Parceiro com os dados do Portal do Contribuinte, como representante legal da empresa (acesso configurado a 05/11/2026 com o apoio de um técnico de informática da AGT). Não é preciso registar outro representante. Este acesso **não** é a credencial dos serviços da API (`sifphml`/`sifp`), que a documentação manda pedir por email. Por decisão do responsável (05/11/2026), o pedido saiu do email do §6; fica por obter antes de qualquer teste em homologação.
3. **Portal do Parceiro** [DOC]: o de testes é `portaldoparceiro.hml.minfin.gov.ao` e o de produção é `portaldoparceiro.minfin.gov.ao`. Lá, «Serviços», «Facturação Electrónica», «Solicitar registo de software» [GUIA].
4. **Consultar** [GUIA]: lista de software, de pedidos de certificação e de certificações. O estado aparece como «Deferido» ou «Indeferido».

## 2. Formulário «Registo de solicitação de software» (três etapas)

### Etapa 1: Informações do software

| Campo | Proposta | Estado |
|---|---|---|
| Nome do software | `VN INVOICE` | **Decidido a 05/11/2026 pelo responsável.** É o valor por omissão de `AGT_PRODUCT_ID` (`src/modules/agt/config/environments.ts`). [HIP] Deve ser o mesmo valor que a aplicação envia em `productId` em cada pedido à AGT. No exemplo oficial, o nome «Meu ERP CERTO» aparece em `productId`, e o DS.120 descreve `productId` como «Nome do Software». Muda-se depois com dificuldade: escolher a grafia final já |
| Registar versão | Marcar | Com a caixa marcada, aparecem os três campos seguintes [GUIA] |
| Chave pública | Texto PEM `-----BEGIN PUBLIC KEY-----` … `-----END PUBLIC KEY-----` | **Pronto a gerar** (§3) |
| Versão | `1.0` | **Decisão do responsável.** [HIP] Corresponde a `productVersion` (exemplo oficial «1.0.1»; no DS.120, «Versão do Software de Facturação»). Fica fixa na configuração da aplicação; o commit (`APP_VERSION`) é outra coisa |
| Quais os documentos o sistema irá emitir | Ver §4 | **Decisão do responsável e do contabilista.** O guia avisa: um tipo esquecido obriga a nova certificação |
| Anexo: Declaração do software (PDF, obrigatória) | Por obter | **Falta o modelo** (§5) |

### Etapa 2: Informações do produtor

Escolhe-se o perfil [GUIA]:

- **Produtor** (a empresa que desenvolve o VN INVOICE e regista em nome próprio). Campos:
  - NIF;
  - nome;
  - email;
  - telemóvel;
  - anexo «Declaração do Produtor» (obrigatório).
- **Representante** (regista em nome do produtor). Campos:
  - país de origem;
  - tipo de documentação e respectivo número;
  - nome do produtor;
  - endereço e país do endereço;
  - telemóvel e email;
  - anexos «Declaração do produtor» e «Declaração do representante» (os dois obrigatórios).

| O que é preciso | Onde está | Estado |
|---|---|---|
| Identificação legal da empresa produtora (NIF, denominação, endereço) | Indicada pelo responsável a 05/11/2026 | **Versão de Negócios SU, LDA**, NIF 5002174308; representante legal Ernesto Pinto Luciano; site `https://vninvoice.co.ao`. Perfil a escolher: **Produtor** (a empresa regista em nome próprio). Falta o endereço. Responde também à parte do J-08 (`docs/consolidacao/06`) sobre quem é o titular do VN INVOICE |
| Email e telemóvel de contacto | Com o responsável | Por indicar no formulário. Sugestão: a conta de email de onde saiu o pedido do §6, para as respostas ficarem no mesmo sítio |
| Declaração do produtor (e do representante, se houver) | | **Falta o modelo** (§5) |

### Etapa 3: Resumo

Mostra o nome do software, os dados do produtor e os anexos; termina em «Solicitar» [GUIA].

### Registar uma versão nova depois

«Registar versão» abre os campos da versão (chave pública, versão, documentos e declaração), preenchidos em duas etapas [GUIA]. [HIP] Cada `productVersion` nova pede este registo. **Perguntar à AGT** (§6) se uma actualização sem mudança fiscal também pede.

## 3. Chave do software (para o campo «Chave pública»)

**O que diz a documentação [DOC]:**
- RSA, no mínimo 2048 bits, em formato PEM.
- O produtor gera o par; a chave privada «nunca deve sair do ambiente do produtor».
- A chave pública é submetida no Portal do Parceiro.
- Se a privada for exposta: gera-se um par novo, actualiza-se a chave pública no portal e marca-se a antiga como revogada.

**A nossa decisão [ARQ]:**
- RSA 4096, cifrada com senha.
- Um par para os testes (`hml`) e outro para a produção.
- Nunca no Git, nunca na imagem.
- No servidor, só como segredo (`docs/agt/authentication.md`).

Gerar **no Mac do responsável** (não no servidor nem no repositório), um par por ambiente. Primeiro o de testes:

```bash
mkdir -p ~/vn-invoice-agt && chmod 700 ~/vn-invoice-agt && cd ~/vn-invoice-agt
```

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -aes-256-cbc -out agt-software-hml.key.pem
```

Pede uma senha: guardar num cofre, junto de uma cópia do ficheiro.

```bash
openssl pkey -in agt-software-hml.key.pem -pubout -out agt-software-hml.pub.pem && chmod 600 agt-software-hml.key.pem
```

```bash
cat agt-software-hml.pub.pem
```

Só o texto da **pública** (`BEGIN PUBLIC KEY`) se cola no campo «Chave pública». É o formato do exemplo oficial. Para produção, repete-se o mesmo com `prod` no nome, no Portal do Parceiro de produção.

## 4. Tipos de documento a seleccionar

A lista oficial do campo `documentType` tem 18 códigos [DOC «Registar Factura»]. Na aplicação:

| Código AGT | Documento | No VN INVOICE | Proposta |
|---|---|---|---|
| FT | Factura | Existe | Seleccionar |
| FR | Factura/Recibo | Existe | Seleccionar |
| NC | Nota de Crédito | Existe (a partir da factura) | Seleccionar |
| ND | Nota de Débito | Existe (a partir da factura) | Seleccionar |
| FA | Factura de Adiantamento | Existe no catálogo | Seleccionar |
| FG | Factura Global | Existe no catálogo | Seleccionar |
| RG | Recibo Geral | O recibo existe; o envio ainda não está suportado | **Contabilista:** a v2 indica RG para o recibo de pagamento; confirmar (AGT-DOC-05) |
| RC | Recibo de Caixa | Não existe | Só para contribuintes no Regime de Caixa do IVA (v2). Não seleccionar, salvo decisão em contrário |
| AF | Factura/Recibo de Autofacturação | No catálogo, indisponível | **Responsável:** vai oferecer-se? Se sim, seleccionar já |
| GF, AC, AR, TV, RE | Factura genérica, aviso de cobrança, aviso de cobrança/recibo, talão de venda, estorno | Não existem | Não seleccionar, salvo decisão em contrário |
| RP, RA, CS, LD | Seguros (prémio, resseguro, co-seguro) | Não se aplicam | Não seleccionar |

A pró-forma não consta da lista oficial e não se comunica (AGT-DOC-05).

**Decisão do responsável (08/12/2026), no formulário de produção:** marcar os 6 tipos que já existem e mais 6 previstos, para não ser preciso nova certificação quando chegarem (o portal avisa que um tipo não indicado obriga a uma). Previstos: «Outros recibos», «Recibo em numerário (cash)», «Factura/Recibo de Autofacturação» (AF), «Talão de Venda» (TV, com o futuro módulo de stock e ponto de venda), «Aviso de Cobrança» (AC) e «Aviso de Cobrança/Recibo» (AR). Ficaram de fora a Factura Genérica (só instituições financeiras), o Estorno e os quatro de seguros. A lista do portal mostra nomes e não códigos: o código dos dois recibos (RG, RC ou outro) continua por confirmar com a AGT (AGT-DOC-05). A Nota de Crédito vem marcada pelo portal e não se pode retirar. A gestão de stock não tem tipo nesta lista: as guias não são facturas (RJF-DOC-04) e o inventário vai no SAF-T de inventário.

## 5. Declarações (software, produtor, representante)

O guia só mostra os campos de carregamento em PDF; **não traz modelo nem diz o que a declaração tem de conter**. Não se redige nenhuma declaração por suposição (INSTRUCOES §3). Antes de preparar os PDF:

- ver se o Portal do Parceiro (menu «Recursos») tem modelos para descarregar;
- se não tiver, pedi-los à AGT (§6).

Com o modelo, prepara-se aqui o texto e o anexo técnico com factos do código (tipos de documento, numeração, assinatura, imutabilidade, cópias).

**Declaração do Software preparada a 08/12/2026, a pedido do responsável** («precisamos de uma declaração do vninvoice para anexar»), sem modelo oficial: o anúncio «Modelos de Documentos» da página inicial do Portal do Parceiro não foi descarregado, e a AGT indicou a 07/12/2026 que os modelos da certificação estão no portal de homologação. Se houver modelo, a declaração ajusta-se a ele.

- **Onde está:** `docs/compliance/declaracoes/` no Mac do responsável (PDF de 3 páginas e o HTML de onde sai). **Fora do Git** (`.gitignore`), porque o repositório é público e a declaração tem a morada, o telefone e os emails do produtor.
- **Conteúdo:** identificação do produtor (denominação como aparece no portal, NIF, sede, representante legal, contactos); software «VN INVOICE» versão 1.0 (`productId` e `productVersion`), SaaS multi-empresa, documentação técnica v2 (`schemaVersion` 2.0) e Decreto Presidencial n.º 71/25; documentos FT, FR, NC, ND, FA e FG (pró-forma sem valor fiscal; RG à espera da confirmação da AGT); funcionalidades implementadas (numeração pela série da AGT, inalterabilidade na base, motor fiscal, validação antes do número, JWS RS256, pedidos de até 30 com `submissionUUID`, consulta de estado, correcção de rejeitados com `documentStatus` C, informação fiscal, isolamento e perfis, separação de ambientes); funcionalidades em conclusão (séries, chaves dos contribuintes, `consultarFactura` e reconciliação, QR, `anularFactura`, ensaio em homologação); declaração expressa de que **não está certificado** e de que a emissão fiscal em produção está bloqueada; compromissos e compromisso de honra.
- **Actualizada a 08/12/2026** com a tabela dos 6 tipos previstos (§4), para coincidir com o formulário. Assinada, carimbada e carregada no portal a 08/12/2026.

**Declaração do Produtor preparada a 08/12/2026**, também sem modelo oficial e fora do Git (2 páginas): identificação do produtor e do software, declarações (produtor e titular dos direitos, registo em nome próprio, NIF activo, Certidão de Conformidade Tributária válida, SaaS operado pelo produtor, ainda não certificado e emissão em produção bloqueada), compromissos e compromisso de honra. Assinada, carimbada e carregada no portal a 08/12/2026.

## 6. Pedido à AGT

Para: `produtores.dfe.dcrr.agt@minfin.gov.ao`. A página «Autenticação» da documentação (v1 e v2) indica este endereço para pedir as credenciais e diz que o pedido deve ter o nome e o NIF da empresa.

**Credenciais da API:** o responsável pediu para retirar o pedido de credenciais deste email (05/11/2026), por já ter acesso ao Portal do Parceiro. **O acesso ao portal não é a credencial da API:** o utilizador e a senha de `sifphml` continuam por obter e pedem-se à parte, quando a homologação avançar.

**Estado:** **enviado a 05/11/2026** pelo Gmail da empresa, com o texto abaixo, depois de confirmado pelo responsável. As respostas vão para `docs/compliance/esclarecimentos/`.

> Assunto: Produtor de software «VN INVOICE»: esclarecimentos para o registo no Portal do Parceiro
>
> Exmos. Senhores. A empresa Versão de Negócios SU, LDA, NIF 5002174308, desenvolve o software de facturação «VN INVOICE» (https://vninvoice.co.ao) e está a preparar o registo no Portal do Parceiro. Pedimos:
> 1. Os modelos (ou o conteúdo obrigatório) da Declaração do Software, da Declaração do Produtor e, se aplicável, da Declaração do Representante.
> 2. Que testes ou demonstrações fazem parte da certificação depois do pedido, e se a emissão em homologação tem de estar a funcionar antes.
> 3. Se o «Nome do software» e a «Versão» do registo são os valores a enviar em `productId` e `productVersion`, e se cada actualização do software pede o registo de uma versão nova.
> 4. Que a especificação em vigor é a documentação publicada no Portal do Parceiro (v1 e v2, `portaldoparceiro.minfin.gov.ao/doc-agt/`), e não o documento DS.120 v1.1 de 06/11/2025, que difere dela, por exemplo, no significado de `unitPrice` e `unitPriceBase`, na `schemaVersion` e no campo `documentCancelReason`. E qual das duas versões web devemos seguir.
> 5. Sobre a v2: (a) na assinatura do `listarFacturas`, o campo é `requestedPage` ou `page`; (b) o arredondamento por excesso de `debitAmount` e o truncamento de `creditAmount` aplicam-se só ao montante da linha ou também ao cálculo de quantidade × preço e do desconto; (c) quando sai a especificação do `anularFactura` e se a certificação a exige; (d) confirmar que o recibo de pagamento de um contribuinte fora do Regime de Caixa do IVA é o RG.
>
> Com os melhores cumprimentos, Ernesto Pinto Luciano, Representante Legal, Versão de Negócios SU, LDA, NIF 5002174308

**Seguimento (04/12/2026):** pedido do XSD oficial do SAF-T (AO) preparado em `saft-ao.md` («Pedido à AGT»), por enviar depois de o responsável confirmar o texto.

**Resposta e seguimento (07/12/2026):** a AGT respondeu ao pedido do XSD com os requisitos da certificação no novo modelo, entre eles a **Certidão de Conformidade Tributária válida**, e com o endereço do Portal do Parceiro de homologação (`https://portaldoparceiro.hml.minfin.gov.ao/`). O responsável respondeu no mesmo dia a pedir a confirmação do NIF colectivo, a sincronização do NIF 5002174308 entre os dois portais e o acesso às APIs e às chaves e NIFs de teste. Detalhe em `docs/compliance/esclarecimentos/2026-12-07-agt-produtores.md`.

**Resposta e seguimento (08/12/2026):** a AGT confirmou que a certificação se faz no portal de **homologação** (registo, todos os cenários de teste às APIs, formulário da consulta de NIF e certificado de homologação) e que a empresa precisa de representante legal no Portal do Contribuinte. No portal de homologação a representação da empresa não aparece; o responsável pediu no mesmo dia a sua activação, o acesso ao WebService de teste e o destino do pedido de produção. Detalhe em `docs/compliance/esclarecimentos/2026-12-08-agt-homologacao.md`.

### Pedido técnico preparado a 12/12/2026 (por enviar)

**Estado:** rascunho, **não enviado**. Envia-o o responsável pelo Gmail da empresa, se concordar com o texto, como «responder a todos» no fio de 08/12/2026: para `produtores.dfe.dcrr.agt@minfin.gov.ao`, com cópia para `apoio.agt@minfin.gov.ao` e os três técnicos, **sem** `dfe.dcrr.agt@minfin.gov.ao`. As respostas vão para `docs/compliance/esclarecimentos/`.

**Porquê agora:** a regra de 08/12/2026 é ler a documentação de homologação antes de mandar perguntas técnicas, mas essa leitura depende da representação legal, que ainda não está activa. O ponto 2 (F11) impede a tarefa de envio de arrancar em homologação (`plano-homologacao.md` §F11) e não se inventa um valor. Os pontos 3 a 6 vêm da releitura de 10/12/2026 (`v2-diferencas.md` §5); os pontos 7 e 8 repetem o que ficou sem resposta (§6 de 05/11/2026 e §9).

**Antes de enviar, o responsável confirma:** se a representação legal já aparece no portal de homologação (se sim, o ponto 1 sai e os pontos técnicos só seguem depois de ler a documentação de lá); e se prefere mandar só os pontos 1 e 2 agora e o resto depois dessa leitura.

> Exmos. Senhores,
>
> Na sequência da nossa mensagem de 08/12/2026, sobre o software «VN INVOICE» 1.0 da Versão de Negócios SU, LDA, NIF 5002174308, vimos reforçar o pedido de acesso e juntar algumas questões técnicas para preparar os cenários de teste em homologação.
>
> 1. Representação legal em homologação. No Portal do Parceiro de homologação continua a não aparecer a representação legal da empresa, o que nos impede de registar o software. Agradecemos a sua activação ou sincronização e o acesso ao serviço de teste das APIs (WebService), com as credenciais, as chaves e os NIFs de teste.
> 2. Número de validação do software nos testes. O objecto `softwareInfoDetail`, assinado na `jwsSoftwareSignature`, inclui o campo `softwareValidationNumber`, que é atribuído com a certificação. Que valor devemos enviar neste campo nos testes em homologação, antes de o software estar certificado?
> 3. «Fatura de Exportação». A página inicial do Portal do Parceiro de homologação refere a «Fatura de Exportação». É um tipo de documento com código próprio, que não encontramos na lista de `documentType` da documentação v2, ou uma factura com o objecto `currency` preenchido?
> 4. Imposto «CET». A tabela de cenários da documentação v2 inclui um imposto «CET» (cenários 17 e 18), mas o campo `taxType` só admite IVA, IS, IEC, CEOC e NS. O que é o CET e com que código deve ser enviado?
> 5. Arredondamento do `currencyAmount`. A descrição do campo indica o arredondamento «matemático» (100,125 passa a 100,13) e a secção das divisas indica a norma ISO 80000-1 (100,125 passa a 100,12). Qual das regras se aplica?
> 6. «10 casas decimais». Confirmam que o aviso da página inicial se refere ao `valorBase` (`unitPrice` × `quantity` truncado à 10.ª casa decimal), e não a outra precisão, por exemplo a do `unitPrice` ou da `quantity`?
> 7. Questões da nossa mensagem de 05/11/2026 ainda sem resposta: (a) na assinatura do `listarFacturas`, o campo é `requestedPage` ou `page`; (b) o arredondamento por excesso do `debitAmount` e o truncamento do `creditAmount` aplicam-se só ao montante da linha ou também ao cálculo de quantidade × preço e do desconto; (c) quando será publicada a especificação do `anularFactura` e se a certificação a exige; (d) se o recibo de pagamento de um contribuinte fora do Regime de Caixa do IVA é o RG.
> 8. Tipos de documento: (a) se os tipos indicados no pedido de registo que ainda não emitimos (Outros recibos, Recibo em numerário, Factura/Recibo de Autofacturação, Talão de Venda, Aviso de Cobrança e Aviso de Cobrança/Recibo) têm de ser demonstrados nos testes de homologação ou se podem ser acrescentados mais tarde sem novo pedido; (b) os códigos de `documentType` de «Outros recibos» e de «Recibo em numerário (cash)».
> 9. QR Code dos documentos impressos. A página «Especificações do QR Code» pede a versão 4 (33×33) com correcção M, que leva no máximo 62 bytes, mas o endereço de consulta tem mais de 100 (117 com o exemplo oficial), o que exige a versão 6 ou 7. Podemos usar a versão mínima onde o endereço cabe, mantendo o resto da especificação? O QR deve constar do documento desde a emissão ou só depois da validação? Em homologação, o QR aponta para o quiosque de produção ou para outro endereço?
> 10. Reenvio depois de uma falha: (a) se a AGT aceita um pedido repetido (o mesmo submissionUUID e o mesmo corpo) dias depois, com o submissionTimeStamp original; (b) o que o consultarFactura devolve para um documento que nunca recebeu e para um documento rejeitado (hoje tratamos o E93 como «não conhecido»).
>
> Com os melhores cumprimentos,
> Representante Legal, Versão de Negócios SU, LDA, NIF 5002174308

## 7. O que a aplicação ainda precisa antes de a AGT a testar

- **A integração com a AGT está desligada** (`AGT_ENVIRONMENT=disabled`) e a Fase 9 espera pela certificação (decisão de 05/11/2026). Se a certificação exigir emissão em homologação (pergunta 2 do §6), **a ordem tem de mudar:** a Fase 9 em homologação vem antes da certificação, sempre com credenciais de testes e nunca de produção.
- **`softwareValidationNumber`:** a AGT atribui-o com a certificação (no exemplo oficial, «C_134»). Entra na configuração depois; até lá, nada se envia em produção.
- **`validarDocumento`:** o adquirente confirma ou rejeita uma factura recebida e indica o IVA dedutível. Já está analisado (`technical-analysis.md` §6.7, I-24) e fora da primeira fase. Não é preciso para emitir, mas pode entrar nos testes da certificação (pergunta em P-AGT-10).
- **Especificação em vigor:** o DS.120 contradiz a documentação web em campos que mexem nos valores enviados. A documentação web v1 e v2 concordam entre si e com o código, por isso seguimos a web e pedimos só a confirmação escrita (P-AGT-16).

## 8. Checklist

- [x] Grafia final do nome do software: `VN INVOICE` (05/11/2026).
- [x] Versão inicial: `1.0` (08/12/2026).
- [x] Identificação legal do produtor: Versão de Negócios SU, LDA, NIF 5002174308 (05/11/2026).
- [x] Endereço e contactos do produtor: na Declaração do Produtor, fora do Git (08/12/2026). No formulário, o email e o telemóvel vêm dos dados da AGT e aparecem «N/A»; actualizar no Portal do Contribuinte.
- [x] Tipos de documento: 12 marcados a 08/12/2026 (§4). Falta o código dos recibos (AGT) e a validação das retenções da autofacturação (contabilista) antes de os oferecer.
- [x] Pares de chaves de testes e de produção gerados no Mac a 08/12/2026 (§3, §9). A pública de testes vai para o portal de homologação.
- [x] Declarações do Software e do Produtor preparadas sem modelo oficial, assinadas e carregadas a 08/12/2026 (§5). Se a AGT pedir o modelo dela, refazem-se.
- [x] Email à AGT enviado (§6) a 05/11/2026.
- [ ] Respostas da AGT arquivadas em `docs/compliance/esclarecimentos/` (a de 07/12/2026 já está; falta a do email de 05/11/2026).
- [x] Certidão de Conformidade Tributária válida da Versão de Negócios SU, LDA (requisito indicado pela AGT a 07/12/2026): na posse do responsável, informado a 07/12/2026. Fica com o responsável; confirmar que continua válida na data do pedido de certificação. **Certidão nova emitida a 26/12/2026, válida até 26/03/2027.**
- [x] NIF 5002174308 reconhecido no Portal do Parceiro de produção: o formulário trouxe-o preenchido a 08/12/2026. Falta confirmar no de homologação.
- [ ] Credenciais da API de homologação (`sifphml`) pedidas e recebidas (fora do email de 05/11/2026).
- [ ] Registo no Portal do Parceiro de homologação. **A ordem inverteu-se:** o de produção foi feito primeiro, a 08/12/2026 (§9).
- [x] Pedido de produção deferido a 29/12/2026 (o de 08/12/2026 foi indeferido, §10). **É o registo do software, não a certificação.**

## 9. Pedido de registo no Portal do Parceiro de produção (08/12/2026)

Feito pelo responsável em `portaldoparceiro.minfin.gov.ao`, «Facturação Electrónica», «Registo de solicitação de software», com o formulário preenchido nesta sessão e conferido no resumo antes de «Solicitar». O portal respondeu «operação realizada com sucesso» e a «Lista de software» mostra:

| Nome do software | Data de registo | Estado |
|---|---|---|
| VN INVOICE | 08/12/2026 | Pendente |

**O que foi enviado:**
- Nome `VN INVOICE` e versão `1.0` («Registar versão» marcado).
- Chave pública RSA 4096 de **produção**. SHA-256 do ficheiro `agt-software-prod.pub.pem`: `44b099ec9567cdadfa51c40729d09f2ae7cebcbd82babc097a0d3592757e26d7`. A privada está cifrada no Mac do responsável (`~/vn-invoice-agt`), fora do Git e do servidor.
- 12 tipos de documento (§4): Factura, Factura/Recibo, Nota de Crédito, Nota de Débito, Factura de Adiantamento, Factura Global, Outros recibos, Recibo em numerário (cash), Factura/Recibo de Autofacturação, Talão de Venda, Aviso de Cobrança e Aviso de Cobrança/Recibo.
- Perfil «Produtor», com o NIF e a denominação lidos pelo portal nos dados da AGT («VERSÃO DE NEGÓCIOS - COMÉRCIO GERAL E PRESTAÇÃO DE SERVIÇOS»).
- Declaração do Software e Declaração do Produtor assinadas e carimbadas (§5).

**O par de testes** (`agt-software-hml.pub.pem`, SHA-256 `675ee68165e71c3ad2a27c8c9b562d65992760682b6d5eba8570d31e9de62b44`) é outro e ainda não foi registado. Vai para o Portal do Parceiro de homologação.

**Isto não é certificação.** O software continua não certificado, a integração com a AGT continua desligada em produção e nada se envia à AGT até haver `softwareValidationNumber` e autorização.

**Resposta da AGT (08/12/2026):** a certificação faz-se em homologação; o destino deste pedido de produção foi perguntado no mesmo dia (`docs/compliance/esclarecimentos/2026-12-08-agt-homologacao.md`).

**Perguntas a fazer à AGT** (no rascunho de 12/12/2026, §6, ponto 8, por enviar):
- Se os 6 tipos previstos têm de ser demonstrados no ensaio de homologação antes da certificação ou se podem ser certificados mais tarde sem novo pedido.
- Se o registo também tem de ser feito no portal de homologação, com a chave de testes, e em que ordem.
- O código AGT de «Outros recibos» e de «Recibo em numerário (cash)» (AGT-DOC-05).

## 10. Novo pedido de registo (submetido e deferido a 29/12/2026)

O pedido do §9 foi **indeferido**. O motivo escrito no portal é uma obrigação declarativa em falta (o detalhe fica com o responsável), a mesma que a AGT indicou por email a 15/12/2026 (`docs/compliance/esclarecimentos/2026-12-15-agt-produtores.md`), e não o software. A certidão emitida a 26/12/2026 declara a empresa cumpridora. O portal não permite corrigir um pedido indeferido, só ver os detalhes, por isso fez-se um novo.

Submetido a 29/12/2026, por ordem do responsável e com a sessão do responsável. A «Lista de software» mostra:

| Nome do software | Data de registo | Estado |
|---|---|---|
| VN INVOICE | 29/12/2026 | **Deferido** (visto no portal a 29/12/2026) |
| VN INVOICE | 08/12/2026 | Indeferido |

**O que foi enviado:** o mesmo do §9 (nome, versão `1.0`, chave pública de produção com a mesma impressão digital, os 12 tipos de documento e o perfil «Produtor»), com anexos novos.

**Anexos (28/12/2026, fora do Git; assinados, carimbados e conferidos a 29/12/2026):**
- **Declaração do Produtor:** cita a certidão e a sua validade. O formulário não tem campo para a certidão, por isso segue no mesmo PDF.
- **Declaração do Software:** o cofre das chaves, `consultarFactura`, a reconciliação diária e o QR passam de «em conclusão» para «implementadas», com a ressalva de que falta o ensaio com os serviços da AGT.

**Isto não é certificação e não desbloqueia a homologação.** A certificação faz-se no portal de homologação, onde a empresa continua a não aparecer. O pedido da representação em homologação e do acesso às APIs foi **enviado a 29/12/2026**, por ordem do responsável, em resposta ao email da AGT de 15/12/2026, com a certidão e as duas declarações em anexo. As perguntas técnicas do §6 (12/12/2026) não seguiram e continuam por enviar.

**Depois do deferimento (visto no portal a 29/12/2026, só em leitura):**
- O detalhe do software mostra «Deferido» e a **versão 1.0 «Pendente»**. As acções da versão são «Ver mais detalhes», «Certificar versão» e «Editar versão».
- **«Certificar versão» não foi aberto nem pedido.** A AGT escreveu a 08/12/2026 que a certificação se faz em homologação, depois de todos os cenários de teste. Não se pede a certificação em produção sem esses testes ou sem a AGT dizer que o caminho mudou.
- O campo NIF do produtor aparece como «N/A» no detalhe, embora o pedido tenha sido feito com o NIF da empresa. Por perguntar à AGT se é só do ecrã.

**Portal de homologação (visto a 29/12/2026, depois do deferimento em produção):**
- A empresa **continua a não aparecer** na «Representação Legal», também na pesquisa pelo NIF. Não se usou «Conta Própria».
- A documentação técnica v2 de homologação está acessível e as suas 15 páginas têm o mesmo texto que as públicas (comparadas por SHA-256 do texto). Não traz credenciais, chaves nem NIFs de teste: têm de vir da AGT.
- A página «Autenticação & Autorização» manda pedir as credenciais por email, com o nome e o NIF da empresa.

## 11. O que a certificação pede (Termos e Condições, lidos a 29/12/2026)

Fonte: «Termos e Condições para Certificação de Software de Facturação Electrónica», que o portal de produção mostra em «Certificar versão» (capturas do responsável). Resumo; à data da leitura **não foram aceites** e nada foi pedido.

- **O software tem de (art. 3.º):** emitir com assinatura digital, código de validação e número sequencial único; comunicar as facturas à AGT; integrar-se com a API; garantir integridade e rastreabilidade; permitir auditoria, exportação e consulta dos documentos em formato estruturado (JSON).
- **O pedido leva (art. 4.º):** manual técnico e funcional; declaração de conformidade legal; **evidência de testes de integração com a API da AGT**; identificação do responsável técnico.
- **Certificado (art. 4.º):** válido **um ano**, renovável com nova avaliação.
- **Obrigações do titular (art. 5.º):** manter o software actualizado, dar suporte, comunicar à AGT as alterações estruturais ou funcionais relevantes e cooperar com auditorias.
- **A AGT compromete-se (art. 6.º)** a disponibilizar a documentação da API e o ambiente de testes.
- **Suspensão ou revogação (art. 7.º):** não conformidade, falhas graves de segurança ou recusa de auditoria, com notificação e prazo para corrigir.

**Consequência:** sem o ensaio em homologação falta a evidência de testes, por isso o pedido de certificação espera por ele.

**Responsável técnico (decisão do responsável, 29/12/2026):** é o próprio representante legal da empresa.

**Segundo email à AGT (enviado a 29/12/2026, por ordem do responsável):** pede a representação da empresa em homologação; as credenciais das APIs, as chaves e os NIFs de teste; o acesso aos testes, com os art. 4.º e 6.º dos Termos, e os modelos do manual e da declaração, se existirem; e o esclarecimento do NIF «N/A» no portal. À espera de resposta.

**Manual técnico e funcional (rascunho de 29/12/2026):** fora do Git, em `docs/compliance/declaracoes/`, porque identifica a empresa e o responsável técnico. Separa o que funciona, o que espera pela AGT e o que não existe. Falta a revisão do responsável e as capturas dos ecrãs. Não foi enviado.

**Encontrado ao escrever o manual:**

- **JSON (art. 3.º):** a exportação em JSON, de um período ou de um documento, foi aprovada e implementada em desenvolvimento a 29/12/2026, com formato interno, e está em produção desde 30/12/2026 (`472ede6`). Falta a AGT dizer se há um esquema oficial ([`plano-exportacao-json.md`](plano-exportacao-json.md)).
- **Recibo:** está implementado, mas a emissão está bloqueada (`documents/domain/lifecycle.ts`, `issueBlockers`). O manual descreve o estado real.
- **Declaração do software:** versão actualizada preparada a 29/12/2026, com o detalhe fora do Git. Por rever e assinar pelo responsável; não foi enviada.
