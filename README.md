# Vestal

O Vestal organiza o histórico familiar de câncer para apoiar a triagem
hereditária do câncer de mama. A pessoa avaliada registra as informações que
conhece, confere o heredograma e compartilha com um profissional um relatório
que relaciona cada resposta do FHS-7 às informações usadas na triagem. O
projeto foi desenvolvido para o Hack Brasil 2026.

**[Apresentação do projeto](https://marcosdecarvalho.github.io/vestal-open/)** ·
**[Avaliação](https://vestal-demo.marcos-carvalho-8d7.workers.dev/experience)** ·
**[Área profissional](https://vestal-demo.marcos-carvalho-8d7.workers.dev/clinician)**

## O que é possível fazer

- **Registrar o histórico familiar.** Informe os parentescos e os episódios de
  câncer conhecidos. Revise o heredograma e as informações antes de enviar o
  caso. O fluxo distingue informações desconhecidas de respostas negativas.
- **Consultar a triagem FHS-7.** Confira os sete itens, as informações que
  sustentam as respostas e os dados que ainda precisam ser esclarecidos.
- **Acompanhar um caso na área profissional.** Consulte o relatório enviado
  e sua versão, assuma o caso, solicite esclarecimentos ou registre a revisão.
  O relatório pode ser impresso ou salvo como PDF pelo navegador.
- **Alternar entre português e inglês.** A interface e o relatório podem ser
  consultados nos dois idiomas com os mesmos dados da avaliação.

Para experimentar o fluxo completo, envie um caso fictício na página de
avaliação. Depois, abra a área profissional **no mesmo navegador** e use a
opção **Abrir demonstração profissional** para localizar o relatório enviado. A demonstração
dispensa cadastro e aceita exclusivamente dados fictícios. A triagem apoia
a revisão profissional e não estabelece um diagnóstico.

## Arquitetura

| Camada | Tecnologia e responsabilidade |
| --- | --- |
| Interface e rotas | React 19, TypeScript e TanStack Start/Router. As rotas servem a avaliação, a área profissional e a API. O Vite gera os artefatos do cliente e do servidor. |
| Domínio | O modelo de avaliação representa pessoas, vínculos, eventos e fontes. As regras do FHS-7 são determinísticas e usam as informações confirmadas. |
| Execução | Cloudflare Workers processa as requisições, aplica as regras de acesso e entrega a interface e a API. |
| Persistência de casos | O Durable Object `CaseStore` usa SQLite para guardar avaliações, versões de relatórios e o fluxo de revisão. No modo de demonstração, um cookie de sessão assinado vincula cada navegador a um armazenamento de casos isolado. |
| Integrações | O adaptador Neon/PostgreSQL com Drizzle atende à verificação opcional de banco em `/api/health`. A assistência de história familiar pode ser testada com exemplos sintéticos, sem chamar um provedor externo. |

O FHS-7 e o BCRAT têm implementações independentes. O repositório inclui o
núcleo determinístico do BCRAT e ferramentas de verificação de referência.
A publicação de estimativas depende de parâmetros aprovados e da validação
da elegibilidade e da paridade numérica.

### Organização do repositório

| Caminho | Conteúdo |
| --- | --- |
| [`src/routes/`](src/routes/) | Rotas da interface e da API. |
| [`src/features/`](src/features/) | Avaliação, heredograma, relatórios e área profissional. |
| [`src/domain/`](src/domain/) | Modelo de avaliação e regras do FHS-7 e do BCRAT. |
| [`src/server/`](src/server/) | Sessões, persistência e integrações executadas no servidor. |
| [`src/i18n/`](src/i18n/) | Textos e seleção de idioma. |
| [`tests/`](tests/) e [`verification/bcrat/`](verification/bcrat/) | Testes, casos sintéticos de referência e ferramentas de verificação. |
| [`wrangler.jsonc`](wrangler.jsonc) | Ponto de entrada do Worker e configuração do Durable Object. |

## Instalação local

Você precisa de Git, Node.js **24.21.0**, npm **11.19.0** e OpenSSL para
gerar a chave de sessão. Quem usa o mise pode executar `mise install` na
raiz do projeto para instalar as versões fixadas de Node.js e npm.

```bash
git clone https://github.com/marcosdecarvalho/vestal-open.git
cd vestal-open
npm ci
```

Em um clone novo, crie o arquivo `.dev.vars` para habilitar o modo de
demonstração. A chave é gerada localmente e o arquivo é ignorado pelo Git.

```bash
umask 077
cat > .dev.vars <<EOF_VARS
VESTAL_ACCESS_MODE=public
VESTAL_JURY_DEMO=enabled
VESTAL_SESSION_KEY=$(openssl rand -hex 32)
EOF_VARS
npm run dev -- --host 127.0.0.1
```

Abra [http://127.0.0.1:3000](http://127.0.0.1:3000). A avaliação está em
[`/experience`](http://127.0.0.1:3000/experience) e a área profissional em
[`/clinician`](http://127.0.0.1:3000/clinician). Use o mesmo endereço e
navegador nas duas etapas para compartilhar a sessão de demonstração.

O fluxo de avaliação e revisão roda localmente, sem conta na Cloudflare,
banco remoto ou chave de API externa. Sem o vínculo opcional
`DATABASE_URL`, `/api/health` retorna HTTP 503 porque verifica o banco
Neon. Avaliações e casos da demonstração usam o SQLite local do
`CaseStore`.

## Testes e build

| Comando | Função |
| --- | --- |
| `npm run check` | Gera os tipos do Worker, verifica TypeScript, executa os testes e compila o projeto. |
| `npm test` | Executa os testes automatizados com Vitest. |
| `npm run build` | Gera os artefatos do cliente e do Worker em `dist/`. |
| `npm run preview` | Compila o projeto e executa uma prévia local do build. |

Para inspecionar o Worker compilado com o Wrangler, encerre o servidor de
desenvolvimento e execute:

```bash
npm run build
npx wrangler dev --config dist/server/wrangler.json --local --ip 127.0.0.1 --port 3000 --inspector-port 0
```

Na distribuição pública, os testes que dependem dos CSVs gerados da
referência BCRAT são ignorados quando ambos os arquivos estão ausentes.
Os testes do núcleo com parâmetros sintéticos continuam incluídos.
