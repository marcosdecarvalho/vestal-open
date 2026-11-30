'use strict';

const translations = {
  'en-US': {
    skip: 'Skip to content',
    nav: 'Main navigation',
    language: 'Language',
    navCase: 'Interactive case',
    navFeatures: 'Features',
    heroTitle: ['Family history,', 'with evidence.'],
    heroLede: 'Vestal organizes family accounts into a pedigree that can be reviewed. Each detail can be checked before it informs hereditary breast cancer screening and a conversation with a healthcare professional.',
    heroCta: 'Explore an example',
    liveHeading: 'Try Vestal',
    liveHelp: 'Submit a fictional case in the assessment. Then open the clinician workspace in the same browser to review the submitted case.',
    livePatient: 'Start an assessment',
    liveClinician: 'Open clinician workspace',
    source: 'Code on GitHub',
    graphTitle: 'Family pedigree',
    syntheticCase: 'Synthetic case',
    diagram: 'Illustrative pedigree across three generations. Cancer history is marked for the maternal grandmother and mother. The person being assessed is highlighted.',
    generationOne: 'Grandparents',
    generationTwo: 'Parents',
    generationThree: 'Person assessed',
    legendEvent: 'Cancer history',
    legendPerson: 'Person assessed',
    trailer: 'From the original account to professional review',
    trailerEnd: 'Prototype · synthetic data',
    caseEyebrow: 'Interactive demonstration',
    caseTitle: 'Follow a case.',
    caseLede: 'Walk through a fictional family history, from checking a family account to a professional reviewing the report.',
    caseName: 'Marina’s family history',
    caseMeta: 'Fictional case · Brazil',
    caseTag: 'Guided demo',
    steps: 'Case steps',
    stepOne: 'Record an account',
    stepTwo: 'Check the evidence',
    stepThree: 'Review the report',
    featureEyebrow: 'Vestal features',
    featureTitle: 'A history you can verify.',
    featureLede: 'People can record what they know. Reviewers can see where each detail came from and ask for clarification.',
    treeTitle: 'Editable pedigree',
    treeBody: 'Organize family relationships and cancer events by generation. Check details in the diagram or the family list.',
    evidenceTitle: 'Traceable evidence',
    evidenceBody: 'Keep the original account linked to the record. Confirm, correct, or clarify ambiguous details before using them in screening.',
    screenTitle: 'FHS-7 screening',
    screenBody: 'Review all seven items with evidence for each answer and see where information is still missing.',
    reviewTitle: 'Professional review',
    reviewBody: 'Share a specific revision. A clinician can review the report, examine its evidence, and request clarification.',
    scopeEyebrow: 'Use and scope',
    scopeTitle: 'Prepare for the next conversation.',
    scopeBody: 'Vestal is designed to help people prepare for an appointment or support family history collection in health services. The goal is for both people and professionals to review the same history, even when parts are missing.',
    localesTitle: 'Portuguese and English',
    localesBody: 'Switch the interface or report language while keeping the same case and jurisdiction.',
    limitsTitle: 'Clinical limits',
    limitsBody: 'A demonstration prototype using fictional data. FHS-7 screening supports professional review. Numerical BCRAT estimates remain unavailable.',
    demoTitle: 'Demo data',
    demoBody: 'Use fictional information only. Both demo areas are open without an account.',
    footer: 'Prototype for Hack Brasil 2026',
    top: 'Back to top',
    fhsReference: 'FHS-7 study',
    description: 'Vestal is a bilingual prototype for an evidence-linked, reviewable family pedigree. Explore a synthetic case.',
  },
  'pt-BR': {},
};

const cases = {
  'pt-BR': [
    ['Relato original', 'Comece pelo que a família sabe.', 'Marina registra a informação em suas próprias palavras. O texto fica disponível para conferência e esclarecimento.', 'Relato de Marina', '“Minha mãe teve câncer de mama aos 54 anos.”', 'A idade se refere ao diagnóstico da mãe.'],
    ['Conferência da evidência', 'Relacione o relato a uma pessoa no heredograma.', 'Marina confere o parentesco, o tipo de câncer e a idade informada. O relato original continua ligado ao registro.', 'Evento confirmado no caso', 'Mãe · Câncer de mama · Diagnóstico aos 54 anos', 'Parentesco de primeiro grau. A informação se refere à mãe, não à pessoa avaliada.'],
    ['Revisão profissional', 'Veja o que sustenta a triagem.', 'O profissional abre a revisão enviada e vê a evidência usada na triagem. Pode pedir esclarecimentos sobre informações ainda incompletas.', 'Exemplo de item FHS-7', 'História de câncer de mama em familiar de primeiro grau', 'Neste caso fictício, o registro confirmado da mãe sustenta a resposta.'],
  ],
  'en-US': [
    ['Original account', 'Start with what the family knows.', 'Marina records the information in her own words. The original wording stays available for review and clarification.', 'Marina’s account', '“My mother was diagnosed with breast cancer at 54.”', 'The age refers to her mother’s diagnosis.'],
    ['Evidence review', 'Link the account to a person in the pedigree.', 'Marina checks the relationship, cancer type, and reported age. The original account stays linked to the record.', 'Confirmed event in this case', 'Mother · Breast cancer · Diagnosed at age 54', 'A first-degree relative. The record refers to her mother.'],
    ['Professional review', 'See the evidence behind the screening answer.', 'The clinician opens the submitted revision and checks the screening evidence. They can ask for clarification when details are still missing.', 'Example FHS-7 item', 'History of breast cancer in a first-degree relative', 'In this fictional case, the confirmed maternal record supports the answer.'],
  ],
};

const byId = (id) => document.getElementById(id);
const copyNodes = [...document.querySelectorAll('[data-copy]')];
const labelNodes = [...document.querySelectorAll('[data-label]')];
const defaultText = new Map(copyNodes.map((node) => [node, node.textContent]));
const defaultLabels = new Map(labelNodes.map((node) => [node, node.getAttribute('aria-label')]));
const description = document.querySelector('meta[name="description"]');
const defaultDescription = description.content;
const title = byId('hero-title');
const localeButtons = [...document.querySelectorAll('[data-lang]')];
const stepButtons = [...document.querySelectorAll('[data-step]')];
const evidenceFields = ['demo-kicker', 'demo-title', 'demo-body', 'demo-label', 'demo-main', 'demo-detail'].map(byId);
let currentLocale = 'pt-BR';
let currentStep = 0;

function renderCase() {
  evidenceFields.forEach((node, index) => {
    node.textContent = cases[currentLocale][currentStep][index];
  });
  stepButtons.forEach((button, index) => {
    button.setAttribute('aria-pressed', String(index === currentStep));
  });
  const portuguese = currentLocale === 'pt-BR';
  byId('demo-progress').textContent = portuguese ? `Etapa ${currentStep + 1} de 3` : `Step ${currentStep + 1} of 3`;
  byId('next-label').textContent = currentStep === 2
    ? (portuguese ? 'Recomeçar' : 'Start over')
    : (portuguese ? 'Próxima etapa' : 'Next step');
}

function selectLocale(locale) {
  currentLocale = locale;
  const dictionary = translations[locale];
  document.documentElement.lang = locale;
  document.title = locale === 'pt-BR' ? 'Vestal | História familiar com evidência' : 'Vestal | Family history with evidence';
  description.content = dictionary.description ?? defaultDescription;
  for (const node of copyNodes) {
    if (node !== title) node.textContent = dictionary[node.dataset.copy] ?? defaultText.get(node);
  }
  for (const node of labelNodes) {
    node.setAttribute('aria-label', dictionary[node.dataset.label] ?? defaultLabels.get(node));
  }
  const [first, second] = dictionary.heroTitle ?? ['História familiar,', 'com evidência.'];
  const emphasis = document.createElement('em');
  emphasis.textContent = second;
  title.replaceChildren(first, document.createElement('br'), emphasis);
  localeButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.lang === locale));
  });
  renderCase();
}

localeButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const locale = button.dataset.lang;
    selectLocale(locale);
    try { localStorage.setItem('vestal-showcase-locale', locale); } catch {}
  });
});
stepButtons.forEach((button) => {
  button.addEventListener('click', () => {
    currentStep = Number(button.dataset.step);
    renderCase();
  });
});
byId('next-step').addEventListener('click', () => {
  currentStep = (currentStep + 1) % cases[currentLocale].length;
  renderCase();
});
try {
  if (localStorage.getItem('vestal-showcase-locale') === 'en-US') selectLocale('en-US');
} catch {}
