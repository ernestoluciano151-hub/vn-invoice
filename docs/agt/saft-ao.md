# SAF-T (AO)

> Estado: **EM ANÁLISE, nada implementado.** 29/10/2026; pedido do XSD acrescentado a 04/12/2026 (§ «Pedido à AGT»).
>
> **Resposta da AGT (07/12/2026):** «a certificação SAFT fica descontinuado» com a facturação electrónica; o software certifica-se pelo novo modelo (APIs, homologação no Portal do Parceiro). Não enviou o XSD nem disse se algum ficheiro SAF-T entra nos testes. Resumo e seguimento em `docs/compliance/esclarecimentos/2026-12-07-agt-produtores.md`. Nada muda no código: o SAF-T continua sem implementação e sem prioridade até a AGT ou a contabilista (F-20) dizerem que é preciso.

## O que está confirmado
Apenas que a API de Facturação Electrónica refere o SAF-T(AO) ao definir o `documentNo` ("em conformidade com o documento SAF-T(AO)") — AGT-FE-v1, "Registar Factura".

## O que NÃO foi confirmado nesta sessão
Não foi consultada nenhuma fonte oficial sobre SAF-T (AO). Por isso **não** se afirma nada sobre:
- versão do schema (XSD) aplicável;
- obrigatoriedade, sujeitos e periodicidade;
- diferenças entre **SAF-T (AO) de facturação**, **SAF-T (AO) de contabilidade** e **ficheiros de inventário** — que são exportações distintas e não se confundem;
- relação entre a facturação electrónica (comunicação em tempo real) e a exportação SAF-T.

## Próximos passos (antes de qualquer código)
1. Obter, em fonte oficial da AGT, o schema XSD vigente e a documentação de cada tipo de ficheiro, com versão e data.
2. Registar cada requisito em `REGISTO_DE_CONFORMIDADE.md` (P-LEG-04).
3. Só depois desenhar `src/modules/saft/` com validação contra o XSD oficial.
4. Testes com dados de demonstração identificados. Um ficheiro gerado sem erros **não** é um ficheiro conforme: tem de validar contra o XSD oficial.

## Pedido à AGT (04/12/2026, enviado a 07/12/2026)

Aprovado pelo responsável a 04/12/2026 («avança»): pedir o XSD oficial no mesmo processo do registo como produtor (`registo-portal-parceiro.md` §6), em resposta ao email de 05/11/2026, que a AGT está a tratar. Vai em paralelo com a pergunta F-20 à contabilista (doc. 06 §2). **Enviado a 07/12/2026 pelo responsável** para `apoio.agt@minfin.gov.ao`, com cópia para `produtores.dfe.dcrr.agt@minfin.gov.ao`, como pedido novo (não como resposta ao email de 05/11/2026). O texto enviado é o de baixo com dois ajustes: apresenta a empresa e o pedido de 05/11/2026, e no ponto 2 tira a data do comunicado da dispensa (24/03/2026, por confirmar). As respostas vão para `docs/compliance/esclarecimentos/`.

> Assunto: Produtor de software «VN INVOICE»: pedido do XSD do SAF-T (AO)
>
> Exmos. Senhores. Na sequência do nosso pedido de esclarecimentos de 05/11/2026 sobre o registo do software «VN INVOICE» no Portal do Parceiro, pedimos ainda:
> 1. O schema XSD oficial do SAF-T (AO) em vigor, com a versão e a data, e a documentação de cada ficheiro (facturação, inventário e contabilidade).
> 2. Se a validação do software exige a exportação do SAF-T de facturação, tendo em conta que os contribuintes que já emitem factura electrónica estão dispensados de o entregar (comunicado da AGT de 24/03/2026).
> 3. Que ficheiros SAF-T fazem parte dos testes da certificação.
>
> Com os melhores cumprimentos, Ernesto Pinto Luciano, Representante Legal, Versão de Negócios SU, LDA, NIF 5002174308
