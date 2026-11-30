/** Guided journey chrome. The shell locale remains the only language switch. */

import type { Locale } from '../../i18n/locale'
import type { JourneyStep } from './steps'

export const journeyPtBR = {
  'journey.eyebrow': 'Percurso do paciente · demonstração sintética',
  'journey.stepOf': 'Etapa',
  'journey.nav.back': 'Voltar sem perder o que você escreveu',
  'journey.nav.next': 'Continuar',
  'journey.nav.finish': 'Concluir',
  'journey.scope':
    'Somente história fictícia. Nenhuma informação real de saúde é necessária nesta demonstração.',

  'journey.start.title': 'Comece por onde faz sentido para você',
  'journey.start.purpose':
    'Escolha uma história já preparada para explorar o fluxo ou comece um perfil fictício vazio.',
  'journey.start.primary': 'Começar pelo caso preparado',
  'journey.start.preparedTitle': 'Caso preparado',
  'journey.start.preparedBody':
    'Uma família fictícia com três gerações já está pronta. Você pode confirmar, corrigir ou remover cada informação.',
  'journey.start.newTitle': 'Novo perfil fictício',
  'journey.start.newBody':
    'Comece com uma pessoa fictícia e construa a família e os eventos manualmente.',
  'journey.start.resumeTitle': 'Continuar de onde parou',
  'journey.start.resumeBody':
    'Seu rascunho neste navegador e a etapa atual foram recuperados.',
  'journey.start.replaceTitle': 'Substituir o rascunho atual?',
  'journey.start.replaceBody':
    'Esta escolha substitui o rascunho deste navegador. Nada que já foi enviado ao serviço é alterado.',
  'journey.start.replaceConfirm': 'Substituir e continuar',
  'journey.start.replaceCancel': 'Manter meu rascunho',

  'journey.story.title': 'Conte a história ou monte a família',
  'journey.story.purpose':
    'Escolha como quer começar. Todas as opções funcionam sem serviços externos e levam à mesma revisão.',
  'journey.story.narrativeTitle': 'Contar com palavras',
  'journey.story.narrativeBody':
    'Escreva o que você sabe sobre a família. Suas palavras ficam guardadas como fonte da história; nenhum dado é inventado a partir delas.',
  'journey.story.narrativePlaceholder':
    'Por exemplo: minha mãe teve câncer de mama aos 52 anos; não sei nada sobre a família do meu pai.',
  'journey.story.narrativeSave': 'Guardar minha história',
  'journey.story.narrativeSaved': 'Suas palavras foram guardadas e estão disponíveis como evidência.',
  'journey.story.visualTitle': 'Montar visualmente',
  'journey.story.visualBody':
    'Use o mapa da família para escolher relações, pessoas e eventos. É o caminho manual completo.',
  'journey.story.hybridTitle': 'Misturar as duas formas',
  'journey.story.hybridBody':
    'Escreva primeiro e depois complete no mapa visual. Recomendamos esta opção quando parte da história é incerta.',
  'journey.story.noAi': 'Sem extração por IA ao vivo: as sugestões são sintéticas e estão identificadas.',
  'journey.story.primary': 'Ir para a revisão da família',

  'journey.family.title': 'Confirme as pessoas, os eventos e a saúde',
  'journey.family.purpose':
    'Revise o que a história trouxe, resolva o que está incerto e responda apenas ao que importa para esta avaliação.',
  'journey.family.people': 'Pessoas na história',
  'journey.family.relations': 'Relações',
  'journey.family.events': 'Eventos registrados',
  'journey.family.questions': 'Itens para revisar',
  'journey.family.reviewHint':
    'Selecione um item pendente para confirmar, corrigir ou rejeitar. Você pode voltar depois.',
  'journey.family.askedOnce':
    'Cada informação conhecida é solicitada uma única vez. Se algo já estiver na história, não perguntamos de novo.',
  'journey.family.unknownTitle': 'Quando você não souber',
  'journey.family.unknownBody':
    'Escolha “Não sei”. Isso fica registrado como desconhecido e nunca é transformado em “não” ou em zero.',
  'journey.family.healthTitle': 'Perguntas de saúde relevantes',
  'journey.family.age': 'Idade no momento desta avaliação',
  'journey.family.ageInvalid': 'Informe uma idade maior ou igual a zero, ou deixe em branco se não souber.',
  'journey.family.jurisdiction': 'Jurisdição das orientações de cuidado',
  'journey.family.symptoms': 'Sintomas atuais relacionados à mama?',
  'journey.family.highRisk': 'Já foi informado por profissional que você tem alto risco?',
  'journey.family.yes': 'Sim',
  'journey.family.no': 'Não',
  'journey.family.unknown': 'Não sei',
  'journey.family.whyTitle': 'Por que perguntamos?',
  'journey.family.whyBody':
    'Essas respostas definem quais orientações se aplicam e o que permanece em aberto. Elas não mudam o idioma da interface.',
  'journey.family.saveAnswers': 'Guardar respostas',
  'journey.family.answersSaved': 'Respostas guardadas nesta revisão.',
  'journey.family.primary': 'Ver o que podemos avaliar',

  'journey.results.title': 'Entenda o que podemos avaliar',
  'journey.results.purpose':
    'Três leituras separadas, cada uma com sua evidência. Nenhuma delas é um diagnóstico.',
  'journey.results.fhsTitle': 'História familiar (FHS-7)',
  'journey.results.fhsBody':
    'Indica se a história familiar atende a critérios publicados de triagem. É um resultado de triagem, não uma probabilidade individual.',
  'journey.results.bcratTitle': 'Risco absoluto (BCRAT)',
  'journey.results.bcratBody':
    'Indisponível nesta base aceita. Nenhuma porcentagem, tabela de referência ou exemplo numérico é calculado ou exibido.',
  'journey.results.guidanceTitle': 'Orientação de cuidado',
  'journey.results.guidanceBody':
    'Uma orientação versionada para a jurisdição escolhida, com fontes e perguntas em aberto visíveis.',
  'journey.results.evidenceTitle': 'Evidência de cada resultado',
  'journey.results.evidenceBody':
    'Abra o relatório para ver pessoas, eventos, fatos, versões e o que ainda não foi confirmado.',
  'journey.results.openReport': 'Abrir o relatório completo',
  'journey.results.loading': 'Preparando o relatório…',
  'journey.results.unavailable': 'Esta revisão não está disponível; nenhuma outra foi usada.',
  'journey.results.primary': 'Salvar, imprimir ou enviar',

  'journey.finish.title': 'Salve, imprima ou envie',
  'journey.finish.purpose':
    'Escolha a revisão que deseja guardar. O envio congela essa revisão e cria um caso sintético para a equipe.',
  'journey.finish.identityTitle': 'Identidade sintética deste navegador',
  'journey.finish.identityBody':
    'Necessária para salvar no serviço. O rascunho local continua disponível antes disso.',
  'journey.finish.createIdentity': 'Criar identidade sintética',
  'journey.finish.save': 'Salvar esta revisão',
  'journey.finish.saved': 'Revisão salva.',
  'journey.finish.print': 'Imprimir ou salvar em PDF',
  'journey.finish.submit': 'Enviar revisão salva',
  'journey.finish.submitNote':
    'Somente a revisão selecionada é enviada. Edições posteriores não alteram o caso sem compartilhamento explícito.',
  'journey.finish.currentDraft': 'Revisão atual do rascunho',
  'journey.finish.savedRevision': 'Revisão salva no serviço',
  'journey.finish.submittedRevisionNone': 'Nenhuma revisão enviada ainda',
  'journey.finish.shareTitle': 'Compartilhar uma revisão posterior',
  'journey.finish.shareBody':
    'Se você salvou uma revisão mais nova que a enviada, compartilhe-a explicitamente com a equipe.',
  'journey.finish.share': 'Compartilhar revisão salva',
  'journey.finish.sharedRevision': 'Revisão compartilhada',
  'journey.finish.viewShared': 'Ver revisão compartilhada',
  'journey.finish.viewPrevious': 'Ver revisão anterior',
  'journey.finish.confirmTitle': 'Envio confirmado',
  'journey.finish.confirmBody':
    'A revisão enviada foi congelada. Você pode voltar ao caso, abrir a caixa de entrada ou continuar editando o rascunho.',
  'journey.finish.caseReference': 'Referência do caso',
  'journey.finish.submittedRevision': 'Revisão enviada',
  'journey.finish.viewCase': 'Ver esta revisão enviada',
  'journey.finish.openInbox': 'Abrir caixa de entrada',
  'journey.finish.inboxEmpty': 'Nenhuma mensagem sintética por enquanto.',
  'journey.finish.primary': 'Voltar ao caso e à caixa de entrada',
  'journey.finish.done': 'Jornada concluída',
} as const

export type JourneyMessageKey = keyof typeof journeyPtBR
export type JourneyMessageDictionary = Record<JourneyMessageKey, string>

export const journeyEnUS = {
  'journey.eyebrow': 'Patient journey · synthetic demonstration',
  'journey.stepOf': 'Step',
  'journey.nav.back': 'Go back without losing your work',
  'journey.nav.next': 'Continue',
  'journey.nav.finish': 'Finish',
  'journey.scope':
    'Fictional history only. No real health information is needed in this demonstration.',

  'journey.start.title': 'Start where it makes sense to you',
  'journey.start.purpose':
    'Choose a prepared story to explore the flow, or begin with an empty fictional profile.',
  'journey.start.primary': 'Start with the prepared case',
  'journey.start.preparedTitle': 'Prepared case',
  'journey.start.preparedBody':
    'A fictional three-generation family is ready. You can confirm, correct or remove any information.',
  'journey.start.newTitle': 'New fictional profile',
  'journey.start.newBody':
    'Start with one fictional person and build the family and events manually.',
  'journey.start.resumeTitle': 'Continue where you left off',
  'journey.start.resumeBody': 'Your draft in this browser and the current step were recovered.',
  'journey.start.replaceTitle': 'Replace the current draft?',
  'journey.start.replaceBody':
    'This choice replaces the draft in this browser. Nothing already submitted to the service is changed.',
  'journey.start.replaceConfirm': 'Replace and continue',
  'journey.start.replaceCancel': 'Keep my draft',

  'journey.story.title': 'Tell the story or build the family',
  'journey.story.purpose':
    'Choose how you want to begin. Every option works without external services and leads to the same review.',
  'journey.story.narrativeTitle': 'Tell it in words',
  'journey.story.narrativeBody':
    'Write what you know about the family. Your words are kept as source evidence; no facts are invented from them.',
  'journey.story.narrativePlaceholder':
    'For example: my mother had breast cancer at 52; I know nothing about my father’s family.',
  'journey.story.narrativeSave': 'Save my story',
  'journey.story.narrativeSaved': 'Your words were saved and are available as evidence.',
  'journey.story.visualTitle': 'Build it visually',
  'journey.story.visualBody':
    'Use the family map to choose relationships, people and events. This is the complete manual path.',
  'journey.story.hybridTitle': 'Mix both approaches',
  'journey.story.hybridBody':
    'Write first, then complete the visual map. Recommended when part of the story is uncertain.',
  'journey.story.noAi': 'No live AI extraction: suggestions are synthetic and clearly labeled.',
  'journey.story.primary': 'Go to family review',

  'journey.family.title': 'Confirm people, events and health',
  'journey.family.purpose':
    'Review what the story brought in, resolve anything uncertain, and answer only what matters for this assessment.',
  'journey.family.people': 'People in the story',
  'journey.family.relations': 'Relationships',
  'journey.family.events': 'Recorded events',
  'journey.family.questions': 'Items to review',
  'journey.family.reviewHint':
    'Select a pending item to confirm, correct or reject it. You can come back later.',
  'journey.family.askedOnce':
    'Each known fact is asked once. If it is already in the story, we do not ask again.',
  'journey.family.unknownTitle': 'When you do not know',
  'journey.family.unknownBody':
    'Choose “I do not know”. It is recorded as unknown and never treated as “no” or as zero.',
  'journey.family.healthTitle': 'Relevant health questions',
  'journey.family.age': 'Age at this assessment',
  'journey.family.ageInvalid': 'Enter an age of zero or more, or leave it blank if you do not know.',
  'journey.family.jurisdiction': 'Guideline jurisdiction',
  'journey.family.symptoms': 'Current breast-related symptoms?',
  'journey.family.highRisk': 'Have you been told by a professional that you are at high risk?',
  'journey.family.yes': 'Yes',
  'journey.family.no': 'No',
  'journey.family.unknown': 'I do not know',
  'journey.family.whyTitle': 'Why we ask',
  'journey.family.whyBody':
    'These answers decide which guidance applies and what stays open. They do not change the interface language.',
  'journey.family.saveAnswers': 'Save answers',
  'journey.family.answersSaved': 'Answers saved in this revision.',
  'journey.family.primary': 'See what we can assess',

  'journey.results.title': 'Understand what we can assess',
  'journey.results.purpose':
    'Three separate readings, each with its own evidence. None of them is a diagnosis.',
  'journey.results.fhsTitle': 'Family history (FHS-7)',
  'journey.results.fhsBody':
    'Whether the family history meets published screening criteria. A screening result, not a personal probability.',
  'journey.results.bcratTitle': 'Absolute risk (BCRAT)',
  'journey.results.bcratBody':
    'Unavailable on this accepted baseline. No percentage, reference table or numeric example is calculated or displayed.',
  'journey.results.guidanceTitle': 'Care guidance',
  'journey.results.guidanceBody':
    'Versioned guidance for the chosen jurisdiction, with sources and open questions visible.',
  'journey.results.evidenceTitle': 'Evidence for each result',
  'journey.results.evidenceBody':
    'Open the report to see people, events, facts, versions and what is still unconfirmed.',
  'journey.results.openReport': 'Open the full report',
  'journey.results.loading': 'Preparing the report…',
  'journey.results.unavailable': 'This revision is unavailable; no other revision was substituted.',
  'journey.results.primary': 'Save, print or submit',

  'journey.finish.title': 'Save, print or submit',
  'journey.finish.purpose':
    'Choose the revision you want to keep. Submitting freezes that revision and creates a synthetic case for the team.',
  'journey.finish.identityTitle': 'Synthetic identity for this browser',
  'journey.finish.identityBody':
    'Required to save to the service. The local draft stays available before that.',
  'journey.finish.createIdentity': 'Create synthetic identity',
  'journey.finish.save': 'Save this revision',
  'journey.finish.saved': 'Revision saved.',
  'journey.finish.print': 'Print or save as PDF',
  'journey.finish.submit': 'Submit saved revision',
  'journey.finish.submitNote':
    'Only the selected revision is submitted. Later edits do not change the case without an explicit share.',
  'journey.finish.currentDraft': 'Current draft revision',
  'journey.finish.savedRevision': 'Revision saved on the service',
  'journey.finish.submittedRevisionNone': 'No revision submitted yet',
  'journey.finish.shareTitle': 'Share a later revision',
  'journey.finish.shareBody':
    'If you saved a revision newer than the submitted one, share it explicitly with the team.',
  'journey.finish.share': 'Share saved revision',
  'journey.finish.sharedRevision': 'Shared revision',
  'journey.finish.viewShared': 'View shared revision',
  'journey.finish.viewPrevious': 'View earlier revision',
  'journey.finish.confirmTitle': 'Submission confirmed',
  'journey.finish.confirmBody':
    'The submitted revision is frozen. You can return to the case, open the inbox, or keep editing the draft.',
  'journey.finish.caseReference': 'Case reference',
  'journey.finish.submittedRevision': 'Submitted revision',
  'journey.finish.viewCase': 'View this submitted revision',
  'journey.finish.openInbox': 'Open inbox',
  'journey.finish.inboxEmpty': 'No synthetic messages yet.',
  'journey.finish.primary': 'Return to case and inbox',
  'journey.finish.done': 'Journey complete',
} as const satisfies JourneyMessageDictionary

export const journeyMessages: Record<Locale, JourneyMessageDictionary> = {
  'pt-BR': journeyPtBR,
  'en-US': journeyEnUS,
}

export function journeyT(locale: Locale): (key: JourneyMessageKey) => string {
  const messages = journeyMessages[locale]
  return (key) => messages[key]
}

export function stepTitleKey(step: JourneyStep): JourneyMessageKey {
  return `journey.${step}.title` as JourneyMessageKey
}

export function stepPurposeKey(step: JourneyStep): JourneyMessageKey {
  return `journey.${step}.purpose` as JourneyMessageKey
}

export function stepPrimaryKey(step: JourneyStep): JourneyMessageKey {
  return `journey.${step}.primary` as JourneyMessageKey
}
