/** Review-only interface strings; clinical codes remain locale-independent. */

import type { Locale } from '../../i18n/locale'
import type {
  EvidenceKind,
  Fhs7ItemId,
  Fhs7Outcome,
  Fhs7RationaleCode,
  Fhs7Status,
} from '../../domain/instruments'
import type { GuidancePath } from '../../domain/instruments'
import type { RunFreshness } from '../../domain/assessment'

export const reviewPtBR = {
  'review.eyebrow': 'Revisão orientada por evidência',
  'review.title': 'Da história confirmada à navegação de cuidado',
  'review.subtitle':
    'FHS-7 e orientações versionadas usam somente fatos confirmados. Cada critério mostra seu estado e seus links de evidência.',
  'review.back': 'Voltar ao estúdio',
  'review.print': 'Imprimir / salvar PDF',
  'review.printNote': 'A impressão usa o estado atual do navegador.',

  'review.scope': 'Demonstração sintética · protótipo, não atendimento',
  'review.aiDisabled': 'IA ao vivo desativada · nenhum provedor é chamado',
  'review.bcratUnavailable': 'BCRAT indisponível: nenhum risco absoluto é calculado ou exibido.',
  'review.notACalculation':
    'FHS-7 apoia a revisão profissional; não é uma porcentagem de risco individual nem um diagnóstico.',

  'review.context.title': 'Contexto de navegação confirmado',
  'review.context.body':
    'Idade, sinais ou sintomas e alto risco conhecido são gravados como contexto clínico. Alterações aqui atualizam somente a frescura da orientação; idioma da interface e população do BCRAT permanecem separados.',
  'review.context.jurisdiction': 'Jurisdição das orientações',
  'review.context.jurisdiction.BR': 'Brasil (MS / INCA)',
  'review.context.jurisdiction.US': 'Estados Unidos (USPSTF)',
  'review.context.jurisdiction.UNSPECIFIED': 'Não especificada',
  'review.context.age': 'Idade atual (anos)',
  'review.context.symptoms': 'Sinais ou sintomas suspeitos',
  'review.context.highRisk': 'Alto risco conhecido (variante, radiação torácica ou doença prévia)',
  'review.context.yes': 'Sim',
  'review.context.no': 'Não',
  'review.context.unknown': 'Desconhecido',
  'review.context.save': 'Salvar contexto e registrar avaliação',
  'review.context.recordAgain': 'Registrar nova avaliação independente',
  'review.feedback.ageRequired': 'Informe uma idade não negativa antes de registrar a avaliação.',
  'review.feedback.recorded': 'Avaliação registrada como execução derivada observada.',
  'review.feedback.refused': 'O registro foi recusado; as entradas mudaram após o início da avaliação.',

  'review.fhs.title': 'FHS-7 — sete critérios',
  'review.fhs.body':
    'Um critério positivo e apoiado define resultado positivo. Sete critérios negativos explicitamente apoiados definem negativo. Lacunas e conflitos permanecem indeterminados.',
  'review.fhs.source': 'Ashton-Prolla et al., BMC Cancer 2009;9:283 · DOI 10.1186/1471-2407-9-283',
  'review.fhs.outcome': 'Resultado do FHS-7',
  'review.fhs.outcome.positive': 'Positivo — encaminhar para revisão profissional',
  'review.fhs.outcome.negative': 'Negativo — todos os sete critérios apoiados como "não"',
  'review.fhs.outcome.indeterminate': 'Indeterminado — lacunas ou conflitos permanecem',
  'review.fhs.item.FHS7-01': 'Familiar de primeiro grau com câncer de mama ou ovário',
  'review.fhs.item.FHS7-02': 'Câncer de mama bilateral em um familiar',
  'review.fhs.item.FHS7-03': 'Câncer de mama masculino em um familiar',
  'review.fhs.item.FHS7-04': 'Uma mulher com câncer de mama e ovário',
  'review.fhs.item.FHS7-05': 'Câncer de mama antes dos 50 anos em um familiar',
  'review.fhs.item.FHS7-06': 'Dois familiares com câncer de mama ou ovário',
  'review.fhs.item.FHS7-07': 'Dois familiares com câncer de mama ou intestino',
  'review.fhs.status.yes': 'Sim (apoiado)',
  'review.fhs.status.no': 'Não (apoiado)',
  'review.fhs.status.unknown': 'Desconhecido',
  'review.fhs.status.conflicting': 'Conflitante / não resolvido',

  'review.rationale.positive.firstDegreeBreastOrOvarian':
    'Doença apoiada em familiar de primeiro grau.',
  'review.rationale.positive.bilateralBreast': 'Doença bilateral apoiada em um familiar.',
  'review.rationale.positive.maleBreast': 'Câncer de mama masculino apoiado.',
  'review.rationale.positive.sameWomanBoth': 'A mesma mulher tem mama e ovário apoiados.',
  'review.rationale.positive.breastBefore50': 'Idade precisa apoiada abaixo de 50 anos.',
  'review.rationale.positive.twoRelativesBreastOrOvarian':
    'Duas pessoas distintas com mama ou ovário apoiados.',
  'review.rationale.positive.twoRelativesBreastOrBowel':
    'Duas pessoas distintas com mama ou intestino apoiados.',
  'review.rationale.negative.explicitCoverage':
    'Negação explícita registrada; nenhuma lacuna foi tratada como "não".',
  'review.rationale.unknown.noFirstDegreeRecorded': 'Nenhum familiar de primeiro grau registrado.',
  'review.rationale.unknown.noCandidates': 'Não há pessoas elegíveis para este critério.',
  'review.rationale.unknown.ageNotPrecise': 'A idade registrada não é precisa.',
  'review.rationale.unknown.ageCrossesCutoff': 'O intervalo etário cruza o ponto de corte de 50 anos.',
  'review.rationale.unknown.missingSexOrSite': 'Sexo ou local do câncer não foi registrado.',
  'review.rationale.unknown.unsupportedNegative': 'Não há evidência suficiente para afirmar "não".',
  'review.rationale.unknown.noProband': 'Não há probanda confirmada.',
  'review.rationale.conflicting.unresolvedEvidence': 'Evidências não resolvidas impedem uma decisão.',
  'review.rationale.conflicting.uncertainKinship': 'Uma relação incerta ainda precisa de esclarecimento.',
  'review.rationale.conflicting.noProband': 'Não há probanda confirmada.',
  'review.rationale.coverage.firstDegreeRelatives': 'Cobertura de familiares de primeiro grau.',
  'review.rationale.coverage.halfSibling': 'Meio-irmão(ã) compartilha apenas um dos pais; grau registrado à parte.',
  'review.rationale.coverage.siblingDegreeUnresolved':
    'Irmão(ã) encontrado(a) por um único pai/mãe confirmado(a); grau exato não estabelecido.',
  'review.rationale.coverage.familyBranches': 'Dois ramos parentais com avós confirmados.',
  'review.rationale.coverage.missingParent': 'Ramificação parental incompleta.',
  'review.rationale.coverage.bowelSite': 'Local intestinal precisa de confirmação explícita.',
  'review.rationale.coverage.uncertainRelationship': 'Relação incerta registrada.',
  'review.rationale.evidence.person': 'Pessoa',
  'review.rationale.evidence.event': 'Evento de câncer',
  'review.rationale.evidence.assertion': 'Afirmação confirmada',

  'review.evidence.title': 'Evidência vinculada',
  'review.evidence.none': 'Nenhuma evidência vinculada.',
  'review.evidence.person': 'Pessoa',
  'review.evidence.event': 'Evento',
  'review.evidence.assertion': 'Afirmação',
  'review.evidence.coverage': 'Cobertura',
  'review.evidence.openStudio': 'Abrir pessoa no estúdio',

  'review.guidance.title': 'Orientação de cuidado — separada do FHS-7',
  'review.guidance.body':
    'A orientação informa navegação, não prescreve exame. Resultados sintomáticos entram na via de avaliação antes de qualquer faixa etária de rotina.',
  'review.guidance.outcome': 'Via de orientação',
  'review.guidance.path.symptomatic-evaluation': 'Avaliação diagnóstica de sinais ou sintomas',
  'review.guidance.path.routine-screening-information': 'Informação de rastreamento organizado',
  'review.guidance.path.familial-risk-review': 'Revisão de risco familiar / encaminhamento',
  'review.guidance.path.incomplete-inputs': 'Entradas incompletas — revisão necessária',
  'review.guidance.path.out-of-scope': 'Fora da faixa organizada — acesso mediante orientação',
  'review.guidance.reason.context.jurisdictionMissing': 'Jurisdição não especificada.',
  'review.guidance.reason.context.ageMissing': 'Idade confirmada ausente.',
  'review.guidance.reason.context.symptomsUnknown':
    'Sinais ou sintomas não foram respondidos explicitamente; não se assume ausência.',
  'review.guidance.reason.context.highRiskUnknown':
    'Alto risco não foi respondido explicitamente; não se assume risco médio.',
  'review.guidance.reason.symptoms.confirmed': 'Sinais ou sintomas confirmados.',
  'review.guidance.reason.symptoms.reported': 'Sinais ou sintomas relatados e não resolvidos.',
  'review.guidance.reason.symptoms.beforeAgeBand': 'A via sintomática precede qualquer faixa etária.',
  'review.guidance.reason.risk.highRiskExcludedFromRoutineScreening':
    'Alto risco conhecido exclui o fluxo de rastreamento de rotina.',
  'review.guidance.reason.risk.fhs7PositiveReferral':
    'FHS-7 positivo inicia encaminhamento para avaliação de risco.',
  'review.guidance.reason.screening.inOrganizedBand': 'Idade dentro da faixa organizada.',
  'review.guidance.reason.screening.interval.2years': 'Intervalo bienal.',
  'review.guidance.reason.screening.outsideOrganizedBand': 'Fora da faixa organizada.',
  'review.guidance.reason.screening.accessByRequestWithOrientation':
    'Acesso por demanda após orientação profissional.',
  'review.guidance.reason.screening.insufficientEvidenceAt75Plus':
    'Evidência insuficiente aos 75 anos ou mais.',
  'review.guidance.reason.screening.belowRoutineBand': 'Abaixo da faixa de rastreamento.',
  'review.guidance.reason.bcrat.unavailable': 'Nenhum número de risco absoluto é exibido.',
  'review.guidance.reviewRequired': 'Revisão profissional necessária',
  'review.guidance.ageBand': 'Faixa organizada',
  'review.guidance.rules': 'Regras aplicadas',
  'review.guidance.sources': 'Fontes da orientação',
  'review.guidance.source.current': 'Vigente',
  'review.guidance.source.superseded': 'Supersedida',
  'review.guidance.source.authority': 'Autoridade',
  'review.guidance.source.published': 'Publicação',
  'review.guidance.source.note': 'Aplicabilidade e limites',
  'review.guidance.source.open': 'Abrir fonte oficial',
  'review.guidance.exceptions': 'Exceções',

  'review.coverage.title': 'Cobertura da história',
  'review.coverage.relatives': 'Familiares de sangue confirmados',
  'review.coverage.firstDegree': 'Primeiro grau',
  'review.coverage.branches': 'Ramos parentais completos',
  'review.coverage.yes': 'Sim',
  'review.coverage.no': 'Não',
  'review.coverage.note':
    'Ramos não informados nunca são contados como "não". Itens pendentes exigem esclarecimento explícito.',

  'review.runs.title': 'Execuções derivadas registradas',
  'review.runs.body':
    'A identidade confirma os dados clínicos avaliados, não a revisão de armazenamento. Registrar outra execução ou trocar o idioma não torna os resultados obsoletos.',
  'review.runs.empty': 'Nenhuma execução registrada nesta instância.',
  'review.runs.instrument': 'Instrumento',
  'review.runs.version': 'Versão',
  'review.runs.inputIdentity': 'Identidade das entradas',
  'review.runs.freshness.current': 'Atual',
  'review.runs.freshness.stale': 'Obsoleta — entradas mudaram',
  'review.runs.freshness.unavailable': 'Indisponível — identidade não verificável',
  'review.runs.legacyNote': 'Execuções legadas do navegador são mantidas como auditoria, não como resultado atual.',
  'review.runs.placeholder': 'Registro independente de espaço reservado — sem significado clínico.',

  'review.questions.title': 'Perguntas clínicas em aberto',
  'review.questions.body':
    'Estes pontos não foram resolvidos silenciosamente. A implementação preserva os códigos e pede revisão clínica.',
  'review.questions.metadata': 'Metadados das fontes e da implementação',
  'review.questions.performance':
    'Sensibilidade 87,6%, especificidade 56,4% e VPP 23,8% (IC 21,5–26,2) vêm da coorte original do sul do Brasil contra fenótipo de câncer hereditário — não são estimativas de precisão da Vestal nem de mutação BRCA.',
} as const

export type ReviewMessageKey = keyof typeof reviewPtBR
export type ReviewMessages = { readonly [K in ReviewMessageKey]: string }

const reviewEnUS: ReviewMessages = {
  'review.eyebrow': 'Evidence-linked review',
  'review.title': 'From confirmed history to care navigation',
  'review.subtitle':
    'FHS-7 and versioned guidance use confirmed facts only. Every criterion shows its status and evidence links.',
  'review.back': 'Back to studio',
  'review.print': 'Print / save PDF',
  'review.printNote': 'Printing uses the current browser state.',

  'review.scope': 'Synthetic demonstration · prototype, not care',
  'review.aiDisabled': 'Live AI disabled · no provider is called',
  'review.bcratUnavailable': 'BCRAT unavailable: no absolute risk is calculated or displayed.',
  'review.notACalculation':
    'FHS-7 supports professional review; it is not an individual risk percentage or a diagnosis.',

  'review.context.title': 'Confirmed navigation context',
  'review.context.body':
    'Age, suspicious signs or symptoms, and known high risk are recorded as clinical context. Changes affect guidance freshness only; interface language and the BCRAT reference population remain separate.',
  'review.context.jurisdiction': 'Guidance jurisdiction',
  'review.context.jurisdiction.BR': 'Brazil (MoH / INCA)',
  'review.context.jurisdiction.US': 'United States (USPSTF)',
  'review.context.jurisdiction.UNSPECIFIED': 'Not specified',
  'review.context.age': 'Current age (years)',
  'review.context.symptoms': 'Suspicious signs or symptoms',
  'review.context.highRisk': 'Known high risk (variant, chest radiation or prior disease)',
  'review.context.yes': 'Yes',
  'review.context.no': 'No',
  'review.context.unknown': 'Unknown',
  'review.context.save': 'Save context and record evaluation',
  'review.context.recordAgain': 'Record another independent evaluation',
  'review.feedback.ageRequired': 'Enter a non-negative age before recording an evaluation.',
  'review.feedback.recorded': 'Evaluation recorded as an observed derived run.',
  'review.feedback.refused': 'Recording was refused; inputs changed after evaluation began.',

  'review.fhs.title': 'FHS-7 — seven criteria',
  'review.fhs.body':
    'One supported positive makes the result positive. Seven supported negatives make it negative. Gaps and conflicts remain indeterminate.',
  'review.fhs.source': 'Ashton-Prolla et al., BMC Cancer 2009;9:283 · DOI 10.1186/1471-2407-9-283',
  'review.fhs.outcome': 'FHS-7 outcome',
  'review.fhs.outcome.positive': 'Positive — refer for professional review',
  'review.fhs.outcome.negative': 'Negative — all seven criteria supported as “no”',
  'review.fhs.outcome.indeterminate': 'Indeterminate — gaps or conflicts remain',
  'review.fhs.item.FHS7-01': 'First-degree relative with breast or ovarian cancer',
  'review.fhs.item.FHS7-02': 'Bilateral breast cancer in one relative',
  'review.fhs.item.FHS7-03': 'Male breast cancer in a relative',
  'review.fhs.item.FHS7-04': 'One woman with both breast and ovarian cancer',
  'review.fhs.item.FHS7-05': 'Breast cancer before age 50 in a relative',
  'review.fhs.item.FHS7-06': 'Two relatives with breast or ovarian cancer',
  'review.fhs.item.FHS7-07': 'Two relatives with breast or bowel cancer',
  'review.fhs.status.yes': 'Yes (supported)',
  'review.fhs.status.no': 'No (supported)',
  'review.fhs.status.unknown': 'Unknown',
  'review.fhs.status.conflicting': 'Conflicting / unresolved',

  'review.rationale.positive.firstDegreeBreastOrOvarian':
    'Supported disease in a first-degree relative.',
  'review.rationale.positive.bilateralBreast': 'Supported bilateral disease in one relative.',
  'review.rationale.positive.maleBreast': 'Supported male breast cancer.',
  'review.rationale.positive.sameWomanBoth': 'The same woman has supported breast and ovarian disease.',
  'review.rationale.positive.breastBefore50': 'Supported precise age below 50 years.',
  'review.rationale.positive.twoRelativesBreastOrOvarian':
    'Two distinct people with supported breast or ovarian disease.',
  'review.rationale.positive.twoRelativesBreastOrBowel':
    'Two distinct people with supported breast or bowel disease.',
  'review.rationale.negative.explicitCoverage':
    'Explicit denial recorded; no gap was treated as “no”.',
  'review.rationale.unknown.noFirstDegreeRecorded': 'No first-degree relative recorded.',
  'review.rationale.unknown.noCandidates': 'No eligible people for this criterion.',
  'review.rationale.unknown.ageNotPrecise': 'The recorded age is not precise.',
  'review.rationale.unknown.ageCrossesCutoff': 'The age interval crosses the cutoff at 50 years.',
  'review.rationale.unknown.missingSexOrSite': 'Sex or cancer site was not recorded.',
  'review.rationale.unknown.unsupportedNegative': 'Insufficient evidence to answer “no”.',
  'review.rationale.unknown.noProband': 'No confirmed proband.',
  'review.rationale.conflicting.unresolvedEvidence': 'Unresolved evidence prevents a decision.',
  'review.rationale.conflicting.uncertainKinship': 'An uncertain relationship still needs clarification.',
  'review.rationale.conflicting.noProband': 'No confirmed proband.',
  'review.rationale.coverage.firstDegreeRelatives': 'First-degree relative coverage.',
  'review.rationale.coverage.halfSibling': 'A half-sibling shares one parent; degree is recorded separately.',
  'review.rationale.coverage.siblingDegreeUnresolved':
    'A sibling found through one confirmed parent only; exact degree not established.',
  'review.rationale.coverage.familyBranches': 'Two parental branches with confirmed grandparents.',
  'review.rationale.coverage.missingParent': 'Incomplete parental branch.',
  'review.rationale.coverage.bowelSite': 'Bowel site needs explicit confirmation.',
  'review.rationale.coverage.uncertainRelationship': 'Uncertain relationship recorded.',
  'review.rationale.evidence.person': 'Person',
  'review.rationale.evidence.event': 'Cancer event',
  'review.rationale.evidence.assertion': 'Confirmed assertion',

  'review.evidence.title': 'Linked evidence',
  'review.evidence.none': 'No linked evidence.',
  'review.evidence.person': 'Person',
  'review.evidence.event': 'Event',
  'review.evidence.assertion': 'Assertion',
  'review.evidence.coverage': 'Coverage',
  'review.evidence.openStudio': 'Open person in studio',

  'review.guidance.title': 'Care navigation — separate from FHS-7',
  'review.guidance.body':
    'Guidance informs navigation; it does not prescribe a test. Symptomatic results enter the evaluation path before any routine age band.',
  'review.guidance.outcome': 'Guidance path',
  'review.guidance.path.symptomatic-evaluation': 'Diagnostic evaluation of signs or symptoms',
  'review.guidance.path.routine-screening-information': 'Organized screening information',
  'review.guidance.path.familial-risk-review': 'Familial-risk review / referral',
  'review.guidance.path.incomplete-inputs': 'Incomplete inputs — review required',
  'review.guidance.path.out-of-scope': 'Outside the organized band — access by orientation',
  'review.guidance.reason.context.jurisdictionMissing': 'Jurisdiction not specified.',
  'review.guidance.reason.context.ageMissing': 'Confirmed age missing.',
  'review.guidance.reason.context.symptomsUnknown':
    'Signs or symptoms were not explicitly answered; absence is not assumed.',
  'review.guidance.reason.context.highRiskUnknown':
    'Known high risk was not explicitly answered; average risk is not assumed.',
  'review.guidance.reason.symptoms.confirmed': 'Signs or symptoms confirmed.',
  'review.guidance.reason.symptoms.reported': 'Signs or symptoms reported and unresolved.',
  'review.guidance.reason.symptoms.beforeAgeBand': 'The symptomatic path precedes any age band.',
  'review.guidance.reason.risk.highRiskExcludedFromRoutineScreening':
    'Known high risk excludes routine screening flow.',
  'review.guidance.reason.risk.fhs7PositiveReferral':
    'A positive FHS-7 initiates referral for risk assessment.',
  'review.guidance.reason.screening.inOrganizedBand': 'Age within the organized band.',
  'review.guidance.reason.screening.interval.2years': 'Biennial interval.',
  'review.guidance.reason.screening.outsideOrganizedBand': 'Outside the organized band.',
  'review.guidance.reason.screening.accessByRequestWithOrientation':
    'Access by request after professional orientation.',
  'review.guidance.reason.screening.insufficientEvidenceAt75Plus':
    'Insufficient evidence at age 75 or older.',
  'review.guidance.reason.screening.belowRoutineBand': 'Below the screening band.',
  'review.guidance.reason.bcrat.unavailable': 'No absolute-risk number is displayed.',
  'review.guidance.reviewRequired': 'Professional review required',
  'review.guidance.ageBand': 'Organized band',
  'review.guidance.rules': 'Applied rules',
  'review.guidance.sources': 'Guidance sources',
  'review.guidance.source.current': 'Current',
  'review.guidance.source.superseded': 'Superseded',
  'review.guidance.source.authority': 'Authority',
  'review.guidance.source.published': 'Published',
  'review.guidance.source.note': 'Applicability and limits',
  'review.guidance.source.open': 'Open official source',
  'review.guidance.exceptions': 'Exceptions',

  'review.coverage.title': 'History coverage',
  'review.coverage.relatives': 'Confirmed blood relatives',
  'review.coverage.firstDegree': 'First degree',
  'review.coverage.branches': 'Parental branches complete',
  'review.coverage.yes': 'Yes',
  'review.coverage.no': 'No',
  'review.coverage.note':
    'Unreported branches are never counted as “no”. Pending items require explicit clarification.',

  'review.runs.title': 'Recorded derived runs',
  'review.runs.body':
    'Identity describes the clinical inputs evaluated, not the storage revision. Recording another run or changing language does not make results stale.',
  'review.runs.empty': 'No run recorded in this instance.',
  'review.runs.instrument': 'Instrument',
  'review.runs.version': 'Version',
  'review.runs.inputIdentity': 'Input identity',
  'review.runs.freshness.current': 'Current',
  'review.runs.freshness.stale': 'Stale — inputs changed',
  'review.runs.freshness.unavailable': 'Unavailable — identity not establishable',
  'review.runs.legacyNote': 'Legacy browser runs remain as audit records, not current results.',
  'review.runs.placeholder': 'Independent placeholder record — no clinical meaning.',

  'review.questions.title': 'Open clinical questions',
  'review.questions.body':
    'These points were not resolved silently. The implementation keeps their codes and asks for clinical review.',
  'review.questions.metadata': 'Source and implementation metadata',
  'review.questions.performance':
    'Sensitivity 87.6%, specificity 56.4% and PPV 23.8% (CI 21.5–26.2) come from the original Southern Brazil cohort against a hereditary-cancer pedigree phenotype — not Vestal accuracy or BRCA mutation prediction.',
}

const messages: Record<Locale, ReviewMessages> = {
  'pt-BR': reviewPtBR,
  'en-US': reviewEnUS,
}

export const reviewT = (locale: Locale) => (key: ReviewMessageKey): string => messages[locale][key]

export const fhsStatusKey = (status: Fhs7Status): ReviewMessageKey =>
  `review.fhs.status.${status}` as ReviewMessageKey

export const fhsOutcomeKey = (outcome: Fhs7Outcome): ReviewMessageKey =>
  `review.fhs.outcome.${outcome}` as ReviewMessageKey

export const fhsItemKey = (id: Fhs7ItemId): ReviewMessageKey =>
  `review.fhs.item.${id}` as ReviewMessageKey

export const rationaleKey = (code: Fhs7RationaleCode): ReviewMessageKey =>
  `review.rationale.${code}` as ReviewMessageKey

export const evidenceKey = (kind: EvidenceKind): ReviewMessageKey =>
  `review.evidence.${kind}` as ReviewMessageKey

export const guidancePathKey = (path: GuidancePath): ReviewMessageKey =>
  `review.guidance.path.${path}` as ReviewMessageKey

export const guidanceReasonKey = (code: string): ReviewMessageKey =>
  `review.guidance.reason.${code}` as ReviewMessageKey

export const jurisdictionKey = (jurisdiction: string): ReviewMessageKey =>
  `review.context.jurisdiction.${jurisdiction}` as ReviewMessageKey

export const freshnessKey = (freshness: RunFreshness): ReviewMessageKey =>
  `review.runs.freshness.${freshness}` as ReviewMessageKey
