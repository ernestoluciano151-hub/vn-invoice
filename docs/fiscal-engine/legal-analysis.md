# Fiscal Engine — Análise legal e fiscal (relatório consolidado)

> Actualizado em 01/11/2026. Fontes **oficiais** (MINFIN/AGT, Diário da República, Portal do Contribuinte, Quiosque AGT); fontes secundárias só para descobrir diplomas.
> **Isto não é parecer jurídico.** Nenhuma regra é activada com base nesta análise: a activação exige revisão profissional (§6) e o processo de `architecture.md` §4.
> Detalhe por regra (artigo, link, vigência, cálculo, estado, natureza, revisão): `tax-rules-register.md` (gerado por `scripts/build-tax-register.py`).

## 1. Metodologia e estado

- 7 áreas investigadas por agentes independentes, cada um obrigado a citar a fonte oficial e um excerto.
- Cada regra foi **re-verificada por um segundo revisor**, que abriu ele próprio o mesmo documento (um revisor por diploma). Muitos diplomas são digitalizações do DR, por isso os revisores usaram OCR e verificação visual.
- O trabalho foi interrompido várias vezes (rede, limites de uso) e retomado a partir do cache; nada foi refeito nem inventado.

Foram feitas **duas passagens completas e independentes**. A 2.ª está **totalmente verificada** e é o registo principal (`tax-rules-register.md`). A 1.ª fica como anexo de verificação cruzada (`tax-rules-register-pass1.md`): extraiu regras com outros identificadores, e as divergências devem ser revistas.

| Área (2.ª passagem) | Regras | Confirmadas | Parciais | Por verificar | Revisão profissional |
|---|---|---|---|---|---|
| IVA — taxas, regimes, exigibilidade | 29 | 28 | 1 | 0 | 13 |
| IVA — isenções e códigos | 43 | 38 | 5 | 0 | 24 |
| IVA cativo | 12 | 8 | 4 | 0 | 9 |
| Retenções (II, IRT, IAC) | 21 | 19 | 2 | 0 | 13 |
| Imposto do Selo | 26 | 24 | 2 | 0 | 19 |
| Regime Jurídico das Facturas / FE | 46 | 42 | 4 | 0 | 19 |
| SAF-T (AO) | 28 | 20 | 8 | 0 | 19 |
| **Total** | **205** | **179** | **26** | **0** | **116** |

1.ª passagem, para comparação: 225 regras (158 confirmadas, 48 parciais, 19 por verificar). Os resultados brutos das duas passagens estão em `data/research/` (local, fora do Git).

- **Confirmada**: fonte oficial e excerto verificados por dois revisores.
- **Parcial**: a fonte confirma a regra, mas o revisor corrigiu o âmbito, a redacção ou a vigência (a correcção está no registo).
- **Revisão profissional**: o verificador sinalizou interpretação material, autorização específica ou esclarecimento oficial, ou a regra não foi verificada.

## 2. Diplomas em vigor identificados

| Diploma | Assunto |
|---|---|
| Lei n.º 7/19 (CIVA), alterada pela Lei n.º 17/19 e **republicada pela Lei n.º 14/23** | IVA |
| Lei n.º 14/25 (OGE 2026) + Circular AGT 01/GACA/GJ/AGT/2026 | Medidas de 2026 (IVA 5% em equipamentos industriais, mudança de regime, isenção de pagamentos móveis) |
| Decreto Legislativo Presidencial n.º 3/14 | Código do Imposto do Selo e Tabela |
| Códigos do Imposto Industrial e do IRT (com alterações) | Retenções |
| **Decreto Presidencial n.º 71/25** (em vigor 6 meses após 20/03/2025) | **Regime Jurídico das Facturas** — revoga o DP 292/18 e o DP 144/23 |
| Decreto Executivo n.º 683/25 | Especificações técnicas da facturação electrónica |
| Decreto Presidencial n.º 312/18 (alterado pelo DP 231/19; derrogado em parte pelo DP 71/25) | SAF-T (AO) |
| **Decreto Executivo n.º 74/19** (rectificado pela Rect. 10/19) | Regras de validação de software (assinatura, hash, menções) |
| Decreto Executivo n.º 317/20 | Estrutura do SAF-T de contabilidade |

## 3. Conclusões que mudam o produto

### IVA
1. **Taxas** (confirmadas): 14% geral; 7% regime simplificado; 7% hotelaria e restauração com 4 condições; 5% para os Anexos I e II. Os 5% para equipamentos industriais em 2026 são parciais: exigem procedimento junto da AGT.
2. **Regimes** (confirmados): geral, simplificado, exclusão e **IVA de caixa** (opção dentro do geral). Só o regime geral liquida IVA na factura; simplificado e exclusão têm menções próprias. → O regime da empresa é dado obrigatório.
3. **Isenções:** o art. 12.º foi alterado pela Lei 14/23. **Conflito confirmado pelo revisor de completude:** a tabela AGT mantém **M10** (bens alimentares, alínea a) revogada, hoje a 5%) e **M16** (jogo, alínea g) revogada). Usar M10 isentaria a 0% bens tributados a 5%. → Os **códigos de isenção ficam todos inactivos** até haver confirmação com o texto republicado e com a tabela AGT v2.
4. **IVA cativo** (confirmado): 100% (Estado, autarquias, petrolíferas) e 50% (BNA, bancos, seguradoras, telecomunicações), com exclusões. Não altera o IVA da factura do vendedor.

### Imposto do Selo
5. Verba **23.3**: os recibos de quitação de créditos comerciais são tributados a **1%** (parcial, revisão).
6. Os sujeitos passivos de IVA do **regime geral estão isentos** dessa verba (Lei 7/19, art. 7.º; parcial, revisão). **Excepção** (CIVA art. 74.º, confirmada): no regime geral, **quem pratique só operações isentas** paga Selo de 1% sobre os recibos.
7. Documentos sujeitos: mencionar o valor do imposto e a data de liquidação. Documentos isentos: averbar a isenção com a norma legal (o texto exacto está por confirmar).
8. Para moeda estrangeira o Selo usa a cotação média do trimestre anterior, enquanto o IVA usa o câmbio de venda do BNA na data de exigibilidade. São regras diferentes.

### Regime das facturas (DP 71/25)
9. A **pró-forma não é factura** (confirmado). O VN INVOICE já a trata como não fiscal.
10. Tipos de documento: Factura, Adiantamento, Genérica, Global, Factura-Recibo, NC, ND, Recibo e Talão de Venda.
11. **Recibo obrigatório em cada pagamento**, total ou parcial, excepto quando se emite factura-recibo. O recibo indica os impostos **retidos, repercutidos e cativos**.
12. Prazo de emissão: **5.º dia útil** após a operação. Numeração sequencial por tipo e ano. **Séries comunicadas à AGT antes de emitir**; uma factura de série não comunicada conta como não emitida.
13. **Anulação/rectificação por NC** com a menção "anulação" ou "rectificação", identificação do documento e prova de conhecimento do adquirente. A anulação directa só é possível em 2 casos.
14. Emissão em triplicado: "original" na 1.ª impressão e "2.ª via, em conformidade com a original" nas reimpressões.
15. Facturação electrónica: obrigatória para Grandes Contribuintes e fornecedores do Estado desde 1/1/2026; para os regimes geral e simplificado a partir de 1/1/2027. Operações ≥ Kz 25 M exigem FE ou Portal. **A confirmar:** um artigo de opinião de 29/10/2026 (fonte secundária) lê os Kz 25 M como facturação da empresa e não como valor da operação, e cita a AGT a dizer que o prazo de 31/12/2026 não será prorrogado. Confirmar no texto do diploma.
16. **Software:**
    - transmissão em tempo real;
    - comunicação bimestral do produtor à AGT;
    - **bloqueio da emissão se a comunicação falhar mais de 60 dias**;
    - controlo de integridade e cópias de segurança.
17. **[corrige análise anterior] DE 74/19:** cada factura e documento rectificativo leva uma **assinatura RSA encadeada com o hash do documento anterior** da mesma série e tipo (SAFT-TEC-02, ainda por verificar). O impresso mostra 4 caracteres do hash seguidos de "Processado por programa validado n.º …/AGT" (RJF-MENC-01, parcial). A relação entre este hash e as assinaturas JWS da FE fica por esclarecer (P-AGT-14).
18. Coimas: factura não emitida 7%, ou 15% se reiterada. O produtor de software paga **Kz 600 000 por período** se o SAF-T falhar por erro seu.

### SAF-T (AO)
19. Regimes geral e simplificado: comunicação **mensal** de facturação; inventário até 15/02; contabilidade até 10/04. A contabilidade é obrigatória a partir do exercício de 2026.
20. Quem já emite FE está **dispensado do SAF-T de facturação** (comunicado AGT de 24/03/2026, confirmado).
21. O XML tem de cumprir o XSD do DP 312/18. A validação oficial acontece na submissão no Portal. **Um ficheiro gerado sem erros não prova conformidade.** O ficheiro XSD oficial ainda não foi obtido.

## 4. Alertas sobre os dados reais (FactPlus, fonte secundária)
- 72 dos 78 artigos usam a isenção "art. 12.º n.º 1 d)". Na tabela AGT, essa alínea corresponde a **livros**, pelo menos na numeração original.
- Se a empresa praticar **só operações isentas**, o CIVA art. 74.º sujeita os seus recibos a **Selo de 1%** (§3.6).
- **Recomendação:** confirmar o enquadramento com um contabilista **antes** de emitir no VN INVOICE.

## 5. O que fica pendente
1. Rever as **30 lacunas e os conflitos** apontados pelo revisor de completude (fim de `tax-rules-register.md`). Os mais graves: M10/M16 apontam para alíneas revogadas; regras do valor tributável e da regularização por NC ainda não extraídas; base da retenção de 6,5% (com ou sem IVA) por confirmar.
2. Ler a documentação AGT v2 e reconciliá-la com a análise da v1 (P-AGT-13), e obter o XSD SAF-T (AO) oficial.
3. Confirmar visualmente os anexos do CIVA (OCR) e o texto actual do art. 12.º.
4. Esclarecer a relação entre o hash encadeado (DE 74/19) e as assinaturas JWS (P-AGT-14).
5. **Designar um profissional** (contabilista ou jurista) para rever o registo: ver §6.

## 6. Revisão profissional
Não existe hoje nenhum profissional designado (P-LEG-07). As questões para contabilista, jurista e AGT estão organizadas em `review-questions.md`. Até essa revisão, só estão activas no motor as regras **internas** (sem afirmação legal).
