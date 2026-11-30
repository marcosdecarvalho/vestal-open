'use strict';

const translations = {
  'en-US': {
    skip: 'Skip to content',
    nav: 'Main navigation',
    language: 'Language',
    navCase: 'Interactive case',
    navFeatures: 'Features',
    navAccess: 'Open Vestal',
    heroCategory: 'Hereditary breast cancer screening',
    heroTitle: ['From family history', 'to clinical review.'],
    heroLede: 'Record your family’s cancer history, check the pedigree, and share an FHS-7 report that shows the information behind each answer.',
    heroCta: 'See the case',
    liveHelp: 'No account required. Use fictional data only. To review a case you submitted, open the clinician workspace in the same browser.',
    livePatient: 'Start an assessment',
    liveClinician: 'Open clinician workspace',
    source: 'Source on GitHub',
    graphTitle: 'Family pedigree',
    figureContext: 'Marina’s family',
    figureEvidenceLabel: 'Marina’s account',
    figureEvidenceQuote: '“My mother was diagnosed with breast cancer at 54.”',
    diagram: 'Illustrative pedigree across three generations. Cancer history is marked for the maternal grandmother and mother. The person being assessed is highlighted.',
    generationOne: 'Grandparents',
    generationTwo: 'Parents',
    generationThree: 'Person assessed',
    legendEvent: 'Cancer history',
    legendPerson: 'Person assessed',
    caseTitle: 'How a case is reviewed',
    caseLede: 'Follow Marina’s history from the initial account through evidence review and into the report.',
    caseName: 'Marina’s family history',
    caseMeta: 'Fictional case · Brazil',
    steps: 'Case steps',
    stepOne: 'Record an account',
    stepTwo: 'Check the evidence',
    stepThree: 'Review the report',
    featureTitle: 'From intake to report',
    featureLede: 'The original account stays linked to the family relationship and cancer history. Reviewers can check where each detail came from and ask for clarification.',
    treeTitle: 'Editable pedigree',
    treeBody: 'Organize family relationships and cancer events by generation. Check details in the diagram or the family list.',
    evidenceTitle: 'Traceable evidence',
    evidenceBody: 'Keep the original account linked to the record. Confirm, correct, or clarify ambiguous details before using them in screening.',
    screenTitle: 'FHS-7 screening',
    screenBody: 'Review all seven items with evidence for each answer and see where information is still missing.',
    reviewTitle: 'Professional review',
    reviewBody: 'Share the report. In the clinician workspace, a reviewer can open the submitted version, examine the evidence, and ask for clarification.',
    scopeTitle: 'A shared family history',
    scopeBody: 'Vestal helps organize family history before an appointment. In the report, clinicians can see what has been recorded and which details still need clarification.',
    localesTitle: 'Portuguese and English',
    localesBody: 'Switch the interface and report language while keeping the same case.',
    limitsTitle: 'The role of FHS-7',
    limitsBody: 'Screening organizes family history findings for clinical review. A screening result does not establish a diagnosis.',
    top: 'Back to top',
    fhsReference: 'FHS-7 study',
    description: 'Vestal brings together family history, an editable pedigree, and FHS-7 screening for clinical review.',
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
const defaultHeroTitle = [...title.childNodes].filter((node) => node.textContent.trim()).map((node) => node.textContent.trim());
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
  document.title = locale === 'pt-BR' ? 'Vestal | História familiar e triagem hereditária' : 'Vestal | Family history and hereditary screening';
  description.content = dictionary.description ?? defaultDescription;
  for (const node of copyNodes) {
    if (node !== title) node.textContent = dictionary[node.dataset.copy] ?? defaultText.get(node);
  }
  for (const node of labelNodes) {
    node.setAttribute('aria-label', dictionary[node.dataset.label] ?? defaultLabels.get(node));
  }
  const [first, second] = dictionary.heroTitle ?? defaultHeroTitle;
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
