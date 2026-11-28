import type { Locale } from './locale'

/**
 * Portuguese is the source dictionary. The English dictionary uses
 * `satisfies MessageDictionary`, so a missing or extra key fails typecheck.
 */
export const ptBR = {
  'meta.landingTitle': 'Vestal — história familiar e cuidado',
  'meta.landingDescription':
    'Uma demonstração sintética que conecta história familiar, evidência e navegação de cuidado.',
  'meta.experienceTitle': 'Vestal — experiência do paciente',
  'meta.experienceDescription':
    'Conheça o percurso sintético da história familiar à navegação de cuidado.',
  'meta.clinicianTitle': 'Vestal — espaço de trabalho profissional',
  'meta.clinicianDescription':
    'Espaço profissional sintético com fila de casos, revisão de FHS-7 e limites explícitos do BCRAT.',

  'language.label': 'Idioma da interface',
  'language.pt': 'Português (Brasil)',
  'language.en': 'English (United States)',
  'language.ptShort': 'PT',
  'language.enShort': 'EN',

  'brand.homeLabel': 'Vestal, ir para a visão geral',

  'nav.label': 'Navegação principal',
  'nav.skip': 'Ir para o conteúdo',
  'nav.overview': 'Visão geral',
  'nav.patient': 'Paciente',
  'nav.clinician': 'Profissional',

  'common.prototype': 'Protótipo',
  'common.synthetic': 'Dados sintéticos',
  'common.planned': 'Planejado',
  'common.availableNow': 'Disponível agora',
  'common.backToOverview': 'Voltar à visão geral',
  'common.openPatient': 'Abrir experiência do paciente',
  'common.openClinician': 'Abrir área profissional',
  'common.externalLink': 'Abre em nova aba',
  'common.status': 'Status',
  'common.plannedSurface': 'Superfície planejada',

  'notice.regionLabel': 'Avisos de escopo',
  'notice.syntheticTitle': 'Somente dados sintéticos',
  'notice.syntheticBody':
    'Esta demonstração usa histórias e perfis fictícios. Não insira dados reais de pacientes ou familiares.',
  'notice.prototypeTitle': 'Protótipo, não atendimento',
  'notice.prototypeBody':
    'A Vestal é um protótipo em desenvolvimento. Nada aqui substitui avaliação, diagnóstico ou orientação de um profissional de saúde.',
  'notice.resultsTitle': 'Resultados clínicos disponíveis e limites',
  'notice.resultsBody':
    'FHS-7 e a orientação de cuidado usam fatos confirmados e evidências vinculadas. BCRAT continua indisponível: nenhum risco absoluto é calculado ou exibido.',

  'landing.eyebrow': 'Demonstração sintética de história familiar',
  'landing.title': 'Uma história de família. Uma leitura clínica mais clara.',
  'landing.subtitle':
    'A Vestal transforma uma narrativa familiar sintética em um pedigree ligado a evidências e prepara conversas independentes de triagem e risco.',
  'landing.primaryCta': 'Explorar a experiência do paciente',
  'landing.secondaryCta': 'Ver a área profissional',
  'landing.heroNote':
    'Sem cadastro. Sem dados reais. Um percurso demonstrativo em português e inglês.',
  'landing.motifTitle': 'Motivo de linhagem familiar',
  'landing.motifAlt':
    'Nós abstratos conectados em uma árvore familiar, com uma linha de evidência em destaque.',
  'landing.motifCaption':
    'Linhagem abstrata: pessoas, relações e uma trilha de evidência.',
  'landing.flowEyebrow': 'Como a demonstração funciona',
  'landing.flowTitle': 'Da história à próxima conversa de cuidado.',
  'landing.flowIntro':
    'Cada etapa preserva a origem da informação e deixa explícito o que ainda é desconhecido.',
  'landing.instrumentsEyebrow': 'Instrumentos planejados',
  'landing.instrumentsTitle':
    'Duas perguntas diferentes, dois instrumentos separados.',
  'landing.instrumentsIntro':
    'A Vestal não trata triagem de história familiar e risco absoluto como a mesma medida.',
  'landing.methodEyebrow': 'Metodologia revisada',
  'landing.methodTitle': 'Fontes antes de resultados.',
  'landing.methodBody':
    'As fontes e os limites dos instrumentos são registrados antes de qualquer resultado. Consulte a publicação original do FHS-7 e as limitações do BCRAT no NCI.',
  'landing.methodFhsLink': 'Estudo original do FHS-7',
  'landing.methodBcratLink': 'Calculadora e limitações do BCRAT',
  'landing.boundaryEyebrow': 'Escopo desta entrega',
  'landing.boundaryTitle': 'A base está pronta. O domínio clínico vem depois.',
  'landing.boundaryBody':
    'Esta etapa entrega a base bilíngue, a página inicial e as entradas de paciente e profissional. O domínio de avaliação, o editor de pedigree, os motores clínicos e os relatórios continuam em pacotes próprios.',

  'flow.stepLabel': 'Etapa',
  'flow.storyTitle': 'História',
  'flow.storyBody': 'Uma narrativa familiar sintética inicia o percurso.',
  'flow.graphTitle': 'Grafo familiar',
  'flow.graphBody':
    'Pessoas, relações e eventos são organizados em um pedigree editável.',
  'flow.evidenceTitle': 'Evidência',
  'flow.evidenceBody':
    'Cada fato confirmado mantém sua origem e seu estado de revisão.',
  'flow.assessmentTitle': 'Avaliação',
  'flow.assessmentBody':
    'FHS-7 e BCRAT permanecem instrumentos independentes, com limites visíveis.',
  'flow.careTitle': 'Cuidado',
  'flow.careBody':
    'A navegação futura conecta evidências a próximos passos sem prescrever.',

  'instruments.fhsName': 'FHS-7',
  'instruments.fhsTag': 'Triagem de história familiar',
  'instruments.fhsBody':
    'Sete critérios publicados sobre câncer de mama e ovário na família. O resultado apoia revisão profissional; não é uma porcentagem de risco individual.',
  'instruments.fhsNote':
    'Implementação e revisão clínica previstas para uma etapa posterior.',
  'instruments.bcratName': 'BCRAT',
  'instruments.bcratTag': 'Risco absoluto',
  'instruments.bcratBody':
    'Modelo do NCI para estimar risco absoluto em pessoas elegíveis, com população de referência definida. É independente do FHS-7.',
  'instruments.bcratNote':
    'Nenhum número é calculado ou exibido nesta entrega. Elegibilidade e paridade de referência continuam sob verificação.',

  'experience.eyebrow': 'Experiência do paciente',
  'experience.title':
    'Um percurso para organizar a história antes de calcular qualquer coisa.',
  'experience.subtitle':
    'A entrada do paciente apresenta o fluxo sintético, os limites do protótipo e o que estará disponível nas próximas etapas.',
  'experience.availableTitle': 'Disponível nesta entrega',
  'experience.availableBody':
    'A base abaixo já funciona localmente e em ambos os idiomas.',
  'experience.availableItem1':
    'Estrutura bilíngue com português como padrão.',
  'experience.availableItem2':
    'Preferência de idioma preservada na navegação e ao recarregar.',
  'experience.availableItem3':
    'Página inicial, entrada do paciente e superfície profissional.',
  'experience.nextTitle': 'Próximas etapas do percurso',
  'experience.nextBody':
    'O domínio da avaliação e os instrumentos clínicos serão adicionados em pacotes separados.',
  'experience.nextItem1':
    'Criar uma avaliação sintética e escolher o modo de história.',
  'experience.nextItem2': 'Construir e revisar o pedigree com evidências.',
  'experience.nextItem3': 'Confirmar fatos e lacunas antes dos cálculos.',
  'experience.nextItem4': 'Executar FHS-7 e BCRAT de forma independente.',
  'experience.nextItem5':
    'Revisar a navegação de cuidado e o relatório bilíngue.',
  'experience.contextTitle': 'Idioma não é jurisdição clínica',
  'experience.contextBody':
    'Trocar o idioma altera apenas a apresentação. A jurisdição das orientações, os fatos clínicos e a população de referência do BCRAT permanecem independentes.',
  'experience.boundaryTitle': 'Antes de qualquer entrada de dados',
  'experience.boundaryBody':
    'A demonstração aceita apenas conteúdo sintético. A identidade do paciente é emitida pelo servidor neste navegador; nenhum dado real, credencial ou modelo ao vivo é usado.',
  'experience.ctaFlow': 'Rever o fluxo completo',
  'experience.ctaClinician': 'Conhecer a área profissional',

  'clinician.eyebrow': 'Área profissional',
  'clinician.title':
    'Uma entrada demonstrativa para o futuro espaço de trabalho clínico.',
  'clinician.subtitle':
    'Esta superfície apresenta o que será construído para profissionais. Ela não autentica, não autoriza e não contém casos.',
  'clinician.noticeTitle': 'Acesso demonstrativo, não autenticação',
  'clinician.noticeBody':
    'Não há cadastro público de profissionais. O acesso será provisionado pela operação da demonstração em uma etapa posterior. Esta página é apenas uma superfície de apresentação e não aplica controle de acesso.',
  'clinician.previewEyebrow': 'O que está planejado',
  'clinician.previewTitle': 'Uma leitura própria para o trabalho clínico.',
  'clinician.previewIntro':
    'A área profissional terá uma leitura orientada a fila de trabalho e revisão de casos sintéticos.',
  'clinician.worklistTitle': 'Fila de trabalho sintética',
  'clinician.worklistBody':
    'Casos demonstrativos com estado de revisão, completude da história e próxima ação.',
  'clinician.caseTitle': 'Revisão do caso',
  'clinician.caseBody':
    'Pedigree, evidências, FHS-7 e BCRAT em uma visão clínica com revisões explícitas.',
  'clinician.auditTitle': 'Histórico e auditoria',
  'clinician.auditBody':
    'Ações simuladas com autoria, data e estado, sem contato externo real.',
  'clinician.boundaryEyebrow': 'Limite desta entrega',
  'clinician.boundaryTitle': 'Nenhum botão nesta página concede acesso.',
  'clinician.boundaryBody':
    'Cadastro, login, provisionamento e verificação de papéis pertencem a pacotes posteriores. A autenticação e o controle de acesso serão aplicados no servidor quando forem implementados.',
  'clinician.nextTitle': 'Enquanto isso',
  'clinician.nextBody':
    'Explore a visão geral ou a entrada do paciente. As duas rotas usam a mesma base bilíngue e os mesmos avisos de escopo.',
  'clinician.ctaPatient': 'Abrir experiência do paciente',

  'footer.tagline':
    'História familiar, evidência e cuidado em uma demonstração bilíngue.',
  'footer.synthetic': 'Demonstração sintética. Nenhum dado real de paciente.',
  'footer.prototype': 'Protótipo em desenvolvimento. Não é orientação médica.',
  'footer.methodology': 'Metodologia e fontes',
} as const

export type MessageKey = keyof typeof ptBR

export type MessageDictionary = Record<MessageKey, string>

export const enUS = {
  'meta.landingTitle': 'Vestal — family history and care',
  'meta.landingDescription':
    'A synthetic demonstration connecting family history, evidence and care navigation.',
  'meta.experienceTitle': 'Vestal — patient experience',
  'meta.experienceDescription':
    'Explore the synthetic path from family history to care navigation.',
  'meta.clinicianTitle': 'Vestal — clinician workspace',
  'meta.clinicianDescription':
    'Synthetic clinician workspace with a case worklist, FHS-7 review and explicit BCRAT limits.',

  'language.label': 'Interface language',
  'language.pt': 'Português (Brasil)',
  'language.en': 'English (United States)',
  'language.ptShort': 'PT',
  'language.enShort': 'EN',

  'brand.homeLabel': 'Vestal, go to overview',

  'nav.label': 'Primary navigation',
  'nav.skip': 'Skip to content',
  'nav.overview': 'Overview',
  'nav.patient': 'Patient',
  'nav.clinician': 'Clinician',

  'common.prototype': 'Prototype',
  'common.synthetic': 'Synthetic data',
  'common.planned': 'Planned',
  'common.availableNow': 'Available now',
  'common.backToOverview': 'Back to overview',
  'common.openPatient': 'Open patient experience',
  'common.openClinician': 'Open clinician workspace',
  'common.externalLink': 'Opens in a new tab',
  'common.status': 'Status',
  'common.plannedSurface': 'Planned surface',

  'notice.regionLabel': 'Scope notices',
  'notice.syntheticTitle': 'Synthetic data only',
  'notice.syntheticBody':
    'This demonstration uses fictional stories and profiles. Do not enter real patient or family data.',
  'notice.prototypeTitle': 'Prototype, not care',
  'notice.prototypeBody':
    'Vestal is a prototype in development. Nothing here replaces assessment, diagnosis or advice from a health professional.',
  'notice.resultsTitle': 'Clinical results available and limits',
  'notice.resultsBody':
    'FHS-7 and care navigation use confirmed facts with linked evidence. BCRAT remains unavailable: no absolute risk is calculated or displayed.',

  'landing.eyebrow': 'Synthetic family-history demonstration',
  'landing.title': 'A family story. A clearer clinical reading.',
  'landing.subtitle':
    'Vestal turns a synthetic family narrative into an evidence-linked pedigree and prepares independent screening and risk conversations.',
  'landing.primaryCta': 'Explore the patient experience',
  'landing.secondaryCta': 'View the clinician workspace',
  'landing.heroNote':
    'No account. No real data. A demonstration path in Portuguese and English.',
  'landing.motifTitle': 'Family lineage motif',
  'landing.motifAlt':
    'Abstract nodes connected in a family tree, with one evidence line highlighted.',
  'landing.motifCaption':
    'Abstract lineage: people, relationships and one evidence trail.',
  'landing.flowEyebrow': 'How the demonstration works',
  'landing.flowTitle': 'From story to the next care conversation.',
  'landing.flowIntro':
    'Each step preserves where information came from and makes what is still unknown explicit.',
  'landing.instrumentsEyebrow': 'Planned instruments',
  'landing.instrumentsTitle': 'Two different questions, two separate instruments.',
  'landing.instrumentsIntro':
    'Vestal does not treat family-history screening and absolute risk as the same measurement.',
  'landing.methodEyebrow': 'Reviewed methodology',
  'landing.methodTitle': 'Sources before results.',
  'landing.methodBody':
    'Instrument sources and limits are recorded before any result. Read the original FHS-7 publication and the NCI BCRAT limitations.',
  'landing.methodFhsLink': 'Original FHS-7 study',
  'landing.methodBcratLink': 'BCRAT calculator and limitations',
  'landing.boundaryEyebrow': 'Scope of this delivery',
  'landing.boundaryTitle': 'The foundation is ready. The clinical domain comes next.',
  'landing.boundaryBody':
    'This stage delivers the bilingual foundation, the landing page and the patient and clinician entries. The assessment domain, pedigree editor, clinical engines and reports remain in their own packages.',

  'flow.stepLabel': 'Step',
  'flow.storyTitle': 'Story',
  'flow.storyBody': 'A synthetic family narrative starts the path.',
  'flow.graphTitle': 'Family graph',
  'flow.graphBody':
    'People, relationships and events are organized in an editable pedigree.',
  'flow.evidenceTitle': 'Evidence',
  'flow.evidenceBody':
    'Each confirmed fact keeps its source and review state.',
  'flow.assessmentTitle': 'Assessment',
  'flow.assessmentBody':
    'FHS-7 and BCRAT remain independent instruments with visible limits.',
  'flow.careTitle': 'Care',
  'flow.careBody':
    'Future navigation connects evidence to next steps without prescribing.',

  'instruments.fhsName': 'FHS-7',
  'instruments.fhsTag': 'Family-history screening',
  'instruments.fhsBody':
    'Seven published criteria about breast and ovarian cancer in the family. The result supports professional review; it is not an individual risk percentage.',
  'instruments.fhsNote':
    'Implementation and clinical review are planned for a later stage.',
  'instruments.bcratName': 'BCRAT',
  'instruments.bcratTag': 'Absolute risk',
  'instruments.bcratBody':
    'An NCI model that estimates absolute risk for eligible people using a defined reference population. It is independent of FHS-7.',
  'instruments.bcratNote':
    'No number is calculated or displayed in this delivery. Eligibility and reference parity remain under verification.',

  'experience.eyebrow': 'Patient experience',
  'experience.title':
    'A path for organizing the story before calculating anything.',
  'experience.subtitle':
    'The patient entry introduces the synthetic flow, the prototype limits and what will be available in later stages.',
  'experience.availableTitle': 'Available in this delivery',
  'experience.availableBody':
    'The foundation below works locally in both languages.',
  'experience.availableItem1':
    'Bilingual foundation with Portuguese as the default.',
  'experience.availableItem2':
    'Language preference preserved across navigation and reload.',
  'experience.availableItem3':
    'Landing page, patient entry and clinician surface.',
  'experience.nextTitle': 'Next steps in the path',
  'experience.nextBody':
    'The assessment domain and clinical instruments will be added in separate packages.',
  'experience.nextItem1':
    'Create a synthetic assessment and choose a story mode.',
  'experience.nextItem2': 'Build and review the pedigree with evidence.',
  'experience.nextItem3':
    'Confirm facts and gaps before any calculation.',
  'experience.nextItem4': 'Run FHS-7 and BCRAT independently.',
  'experience.nextItem5':
    'Review care navigation and the bilingual report.',
  'experience.contextTitle': 'Language is not clinical jurisdiction',
  'experience.contextBody':
    'Changing the language changes presentation only. Guideline jurisdiction, clinical facts and the BCRAT reference population remain independent.',
  'experience.boundaryTitle': 'Before any data entry',
  'experience.boundaryBody':
    'The demonstration accepts synthetic content only. The patient identity is server-issued for this browser; no real data, credential or live model is used.',
  'experience.ctaFlow': 'Review the full flow',
  'experience.ctaClinician': 'Explore the clinician workspace',

  'clinician.eyebrow': 'Clinician workspace',
  'clinician.title':
    'A demonstration entry to the future clinical workspace.',
  'clinician.subtitle':
    'This surface presents what will be built for professionals. It does not authenticate, authorize or contain cases.',
  'clinician.noticeTitle': 'Demonstration access, not authentication',
  'clinician.noticeBody':
    'There is no public clinician registration. Access will be provisioned by demonstration operations in a later stage. This page is a presentation surface only and does not enforce access control.',
  'clinician.previewEyebrow': 'What is planned',
  'clinician.previewTitle': 'A dedicated reading for clinical work.',
  'clinician.previewIntro':
    'The clinician area will be organized around a worklist and review of synthetic cases.',
  'clinician.worklistTitle': 'Synthetic worklist',
  'clinician.worklistBody':
    'Demonstration cases with review state, history completeness and next action.',
  'clinician.caseTitle': 'Case review',
  'clinician.caseBody':
    'Pedigree, evidence, FHS-7 and BCRAT in one clinical view with explicit revisions.',
  'clinician.auditTitle': 'History and audit',
  'clinician.auditBody':
    'Simulated actions with actor, date and state, without real external contact.',
  'clinician.boundaryEyebrow': 'Boundary of this delivery',
  'clinician.boundaryTitle': 'No button on this page grants access.',
  'clinician.boundaryBody':
    'Registration, sign-in, provisioning and role checks belong to later packages. Authentication and access control will be enforced on the server when implemented.',
  'clinician.nextTitle': 'In the meantime',
  'clinician.nextBody':
    'Explore the overview or the patient entry. Both routes use the same bilingual foundation and scope notices.',
  'clinician.ctaPatient': 'Open patient experience',

  'footer.tagline':
    'Family history, evidence and care in a bilingual demonstration.',
  'footer.synthetic': 'Synthetic demonstration. No real patient data.',
  'footer.prototype': 'Prototype in development. Not medical advice.',
  'footer.methodology': 'Methodology and sources',
} as const satisfies MessageDictionary

export const messages: Record<Locale, MessageDictionary> = {
  'pt-BR': ptBR,
  'en-US': enUS,
}

export function getMessages(locale: Locale): MessageDictionary {
  return messages[locale]
}
