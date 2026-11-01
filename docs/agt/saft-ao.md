# SAF-T (AO)

> Estado: **EM ANÁLISE — nada implementado.** 29/10/2026.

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
