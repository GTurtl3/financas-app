# FinançasApp — Gestão Financeira Pessoal Local

[![Licença: MIT](https://img.shields.io/badge/licença-MIT-blue.svg)](LICENSE)

🌐 [English](README.md) · **Português (PT-PT)**

Aplicação web pessoal e **estritamente local** para gerir finanças e
economia doméstica: contas e movimentos, importação de extratos de qualquer
banco sem duplicados silenciosos, pessoas/dívidas/acertos, planeamento,
orçamentos, património líquido, objetivos de poupança, investimentos,
créditos, relatórios e simuladores.

**Modelo de dados:** o GitHub guarda apenas código base. A base de dados, os
extratos e os backups nascem e ficam no computador onde a app corre — clonar
a app noutro PC cria uma base de dados local nova nesse PC. A app não faz
chamadas externas.

> Âmbito: esta app é só finanças/economia. Tarefas, calendário e agente
> pessoal são (ou serão) aplicações separadas, que podem consumir a API
> desta app.

---

## Descarregar e abrir

[![Descarregar](https://img.shields.io/badge/⬇_Descarregar-última_release-green)](https://github.com/GTurtl3/financas-app/releases/latest)

- **Windows/Linux/macOS, sem Docker/terminal:** descarrega o portátil do
  teu sistema (`financas-app-v<versão>-windows-x64-portable.zip`,
  `-linux-x64-portable.tar.gz` ou `-macos-arm64-portable.tar.gz`), extrai e
  faz duplo clique no launcher — servidor e web abrem juntos, dados fora
  da pasta do programa. Guia: [`docs/instalar-portatil.pt.md`](docs/instalar-portatil.pt.md).
- **App desktop:** instalador Tauri da mesma release (cliente emparelhado;
  o servidor acima/Docker tem de estar a correr).
- **Telemóvel:** instala a PWA ligada por Tailscale HTTPS ao computador de
  casa — ver [`docs/telemovel.md`](docs/telemovel.md). Sem APK oficial.

Limites honestos: os builds **não são assinados** (ainda sem certificado),
por isso SmartScreen/Smart App Control no Windows e Gatekeeper no macOS
podem avisar ou bloquear.
Verifica os downloads com o `SHA256SUMS.txt` da release. Se ainda não
houver release publicada ou o sistema bloquear o bundle portátil, usa o
instalador Docker 1 clique abaixo — é a via garantida.

### Qual ficheiro devo escolher?

| Sistema | Ficheiro | Notas |
|---|---|---|
| Windows x64 | `financas-app-v1.2.0-windows-x64-portable.zip` | Extrair, duplo clique no launcher; sem Docker/terminal |
| Linux x64 | `financas-app-v1.2.0-linux-x64-portable.tar.gz` | Extrair, abrir `Abrir-Financas.sh` |
| macOS arm64 | `financas-app-v1.2.0-macos-arm64-portable.tar.gz` | Extrair, abrir `Abrir-Financas.command` |
| Servidor caseiro | Imagem GHCR `ghcr.io/gturtl3/financas-app:1.2.0` | Docker; dados no volume |
| Telemóvel | PWA via Tailscale HTTPS | Sem APK oficial nesta release |
| Código-fonte | Arquivo do repositório | Node 24; para desenvolvimento |

Atualizar desde a v1.1.4: substituir só a pasta do programa (os dados vivem fora dela) ou fazer pull da imagem nova. No primeiro arranque, as migrações criam um `.pre-v<N>.bak` verificado junto à base de dados antes de a alterar. Verificar primeiro o ficheiro com o `SHA256SUMS.txt` (comandos em [`SECURITY.pt.md`](SECURITY.pt.md)).

## Instalar — escolhe uma forma

| Queres | Forma mais fácil | Onde ficam os dados |
|---|---|---|
| **Só usar neste computador** | Instalador 1 clique abaixo (Docker) | Neste computador |
| **Usar no browser / telemóvel** | Mesmo instalador, depois PWA via Tailscale | Neste computador/servidor |
| **App desktop ou mobile** | Shells nativas (Tauri/Capacitor), emparelhadas ao servidor | Neste computador/servidor |
| **Desenvolver / contribuir** | Setup Node 24 mais abaixo | No teu clone |

### Instalar em 1 clique (para toda a gente)

Sem compilar nada, sem Node: só precisas do Docker (o instalador ajuda a
instalá-lo se faltar).

- **Windows:** descarrega `Instalar-Financas.bat` + `install.ps1` e faz
  duplo clique no `.bat`.
- **Linux/macOS:** `./install.sh`

O instalador cria a pasta `FinancasApp`, descarrega a imagem publicada
(`ghcr.io/gturtl3/financas-app`), arranca a app e abre
**http://localhost:3001**. Correr outra vez **atualiza** — os dados vivem
no volume Docker `financas-data` e nunca são apagados pelo instalador.
Telemóvel: guia passo a passo em [`docs/telemovel.md`](docs/telemovel.md).

> A imagem GHCR é pública: instala sem login nem conta GitHub.

### Apps desktop e mobile

A mesma interface também compila como **app desktop (Tauri)** e **app
mobile (Capacitor)**. São clientes emparelhados: a base de dados fica no
teu PC/servidor caseiro, por isso o servidor tem de estar ligado.
Instaladores assinados e releases nas lojas **ainda não existem** — hoje,
compilar exige Rust (desktop) ou Android Studio/Xcode (mobile). Guia:
[`docs/apps-nativas.md`](docs/apps-nativas.md). Se não quiseres app nativa,
a via browser/PWA acima não precisa de instalação extra.

## Funcionalidades

### Contas e movimentos
- Contas genéricas — qualquer banco, cartão ou dinheiro físico — cada uma
  com a sua moeda (ISO). Seed inicial: só `Dinheiro`
  a 0 €, mais categorias base — nenhuma conta bancária é pré-criada;
  contas detetadas só são criadas com a tua confirmação.
- Criação manual, edição, filtros combinados, ordenação por
  data/descrição/valor, categorização inline, transferências internas e
  ligação de pares existentes (transferência interna ou despesa ↔ reembolso).
- Ações em massa: atribuir categoria/tipo/tags ou desassociar perfil a vários
  movimentos numa única transação SQLite.
- Categorias com tipo `BOTH` (despesa e receita, ex.: Viagens) e tags
  transversais (`#MBWAY`, `#Fixo`, `#Férias`, `#Reembolsável` por omissão),
  com filtros por perfil/tag e rankings no dashboard.
- Estatísticas em **Custo Real** (desconta divisões devidas por terceiros,
  reembolsos e acertos) vs. **Fluxo de Caixa**, vistas mensal/anual/
  personalizada e drill-down por categoria.

### Importação universal de extratos
- Formatos: **CSV/TSV, XLS/XLSX, OFX/QFX, QIF e MT940** (upload até 5 MB).
  PDF de extrato Santander é lido automaticamente com validação de saldo inicial/final; outros PDFs são recusados com mensagem clara. Podes selecionar até 500 ficheiros; são processados numa fila interna em lotes de 10 ficheiros/25 MB, com progresso e nova tentativa dos falhados.
- Reconhecimento automático com pontuação de confiança e pré-visualização:
  codificação (UTF-8/UTF-16/windows-1252), separador, linha de cabeçalho,
  colunas data/descrição/valor/saldo/débito/crédito, formato de data
  (DMY/MDY/YMD), separador decimal e sinal/inversão — tudo editável antes
  de confirmar.
- Perfis incluídos para **Santander** e **Revolut** (ignora `PENDING` da
  Revolut; `Topup`/*Pockets* marcados como `TRANSFER`) e **perfis guardados
  pelo utilizador**: mapeias as colunas de um banco novo uma vez e reutilizas.
- **Quarentena anti-duplicados** em todas as origens: deteção por hash
  (`external_hash` com índice de ocorrência) e semelhança (±2 dias e
  descrição), vista lado a lado, proteção anti-duplicados na própria
  quarentena. Suspeitos nunca entram em silêncio.
- `balance_check`: reconciliação do saldo do extrato com o saldo da conta
  após importar.
- Sugestões de regras a partir de movimentos repetidos sem categoria —
  só aplicadas com confirmação.

### Automação e regras
- Regras de auto-categorização não-destrutivas que podem atribuir categoria,
  tipo, perfil (pessoa/entidade) e tags.
- Regras em 1 clique ao categorizar inline e dicionário de entidades comuns
  portuguesas (supermercados, transportes, restauração, subscrições,
  serviços, taxas/comissões).
- **Auto-Organizar Tudo**: aplica regras, categoriza entidades conhecidas,
  cria/associa perfis detetados e emparelha transferências internas entre
  contas (±2 dias).
- Categorização rápida por entidade para limpar backlog sem categoria.

### Pessoas, dívidas e acertos
- Perfis tipificados (`Pessoa` ou `Entidade`) com deteção automática e
  criação em lote a partir dos extratos.
- Associação direta de movimentos a perfis, com total gasto/recebido e
  balanço líquido por perfil.
- Divisão de despesas por uma ou várias pessoas, dívidas avulsas, acertos em
  dinheiro ou ligados a transferências bancárias, sugestões automáticas e
  acertos em lote.

### Planeamento e orçamentos
- Subscrições/pagamentos recorrentes (periodicidade, conta, categoria, tag,
  perfil) e faturas por pagar com prazo/estado (vencidas assinaladas).
- Previsão de tesouraria a 30/90 dias com saldo mínimo e alertas.
- Reconciliação sugerida com movimentos importados (confirmação manual,
  ambiguidade assinalada).
- Orçamentos mensais por categoria ou tag: alertas a 80%/100%,
  "podes gastar X/dia até ao fim do mês" e rollover opcional.

### Património, objetivos, investimentos e créditos
- **Património líquido**: contas + bens + investimentos − passivos −
  dívidas/créditos, itens manuais e snapshots com gráfico de evolução.
- **Objetivos de poupança**: meta, prazo, contribuições ligáveis a
  movimentos/conta, progresso, ritmo mensal, previsão de data e valor
  mensal necessário.
- **Investimentos**: posições (ativo, quantidade fracionária, custo médio),
  preços manuais ou importados por CSV colado (sem rede), rentabilidade,
  dividendos e retorno total; o valor entra no património.
- **Empréstimos/créditos**: capital, taxa, prazo, tabela de amortização
  (prestação constante), custo total/juros, pagamentos ligáveis a
  movimentos e saldo em dívida no património.

### Relatórios, simuladores e insights
- Relatório mensal/anual (receitas, despesas, saldo, taxa de poupança, por
  categoria/conta, top despesas) e exportação CSV local.
- Resumo tipo IRS genérico (não é documento fiscal oficial).
- Simuladores: juros compostos/poupança mensal e custo anual das
  subscrições.
- Insights: subida de preço em recorrentes (último pagamento vs. mediana),
  despesa anómala por categoria vs. mediana de 6 meses e custo por
  pessoa/entidade ao longo do tempo.

### Backup, restauro e auditoria
- Backup manual consistente a quente da BD SQLite, **sempre encriptado**
  (`.sqlite.enc`, envelope AES-256-GCM) com uma `backup.key` local guardada
  fora da pasta `backups/`; uma passphrase opcional (ou `BACKUP_PASSPHRASE`)
  acrescenta uma segunda forma de desencriptar noutro computador.
- Backup automático agendável (intervalo configurável, mantém 10, corre com
  o servidor ligado), encriptado da mesma forma, tal como o pré-restauro.
- **Kit de Recuperação** exportável/importável no Mais → Sistema:
  guarda-o fora deste computador — sem a chave ou a passphrase, o backup não
  é recuperável. Não copies a pasta de dados inteira para cloud sem
  encriptação (a chave iria junto).
- Restauro pela UI com confirmação e backup pré-restauro automático.
- **Cofre (opt-in):** encripta a base de dados em repouso (`.vault`,
  AES-256-GCM + scrypt, envelope KEK/DEK). A app arranca bloqueada e pede a
  passphrase do Cofre (ou a Recovery Key, mostrada uma única vez e
  reintroduzida para ativar); a BD vive depois em memória e é persistida
  atomicamente a cada alteração. A ativação migra a BD atual com um backup
  pré-Cofre verificado (`.pre-vault.bak`, removido após o primeiro
  desbloqueio com sucesso). Desativar/exportar em claro estão em
  Mais → Sistema, com credencial + confirmação escrita. Os backups continuam
  encriptados à parte e o restauro funciona em modo Cofre.
- Registo de auditoria local e desfazer eliminação de movimentos.

### Interface
- Design system com tokens semânticos, tema claro/escuro automático via
  `prefers-color-scheme`, fonte do sistema, sem CDN nem dependências de UI.
- Acessibilidade WCAG 2.2 AA: contraste ≥ 4.5:1, foco visível, skip-link,
  labels associados, `aria-current`, modais com `role="dialog"` e Escape,
  alvos de toque ≥ 40 px, `prefers-reduced-motion` respeitado.
- Movimentos, Análise, Início, Planeamento e Pessoas/Dívidas
  construídos só com os templates Ui* do design system (tabela,
  botões, campos, modal, cartões de métrica, alternadores com
  teclado, estados vazio/loading/erro); com a base vazia, o Início
  mostra um onboarding leve de 3 passos (importar
  extrato → ligar transferências → organizar os 10 maiores grupos),
  ignorável e sem bloquear a navegação.
- Responsivo: sidebar em ecrãs grandes, navegação móvel com botão rápido
  **+** para registar movimento e cartões em ecrãs pequenos.
- Valores monetários com dígitos tabulares e sinal explícito (+/−).
- **Idiomas:** português (PT-PT) e inglês, com deteção automática do
  idioma do browser e seletor na app (escolha guardada localmente).

---

## Instalar fácil — Docker (recomendado)

Sem Node, sem npm, sem compilar nada no teu PC. Precisas só do
[Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows/Mac)
ou Docker Engine (Linux).

```powershell
git clone https://github.com/GTurtl3/financas-app.git
cd financas-app
docker compose up -d --build
```

**Sem compilar (imagem publicada):** a imagem é publicada no GHCR a cada
push para `main` (ver [`.github/workflows/publish-image.yml`](.github/workflows/publish-image.yml))
e é pública — basta o ficheiro `compose.release.yml`, sem clone, build nem login:

```powershell
docker compose -f compose.release.yml up -d
docker compose -f compose.release.yml pull   # atualizar (dados ficam)
docker compose -f compose.release.yml up -d --force-recreate   # aplicar a atualização
```

> O repositório e a imagem GHCR são públicos (open source, MIT); a imagem
> contém só código, nunca dados — os teus dados ficam sempre no teu PC.

Abre **http://localhost:3001**. A base de dados e os backups vivem no volume
Docker `financas-data` (sobrevivem a updates e a apagar o contentor).
A porta é publicada **só em loopback** (`127.0.0.1`): a app não fica exposta
à rede local nem à internet.

Comandos do dia a dia:

```powershell
docker compose ps          # estado + healthcheck
docker compose logs -f     # logs
docker compose down        # parar (dados ficam no volume)
docker compose up -d --build --force-recreate   # atualizar depois de git pull
```

**Trazer a tua BD existente para o volume** (para a app primeiro e faz backup
do ficheiro `.sqlite`):

```powershell
docker compose up -d --build
docker compose stop
docker compose cp G:\Projetos\financas-app\data\financas.sqlite financas:/data/financas.sqlite
docker compose cp G:\Projetos\financas-app\data\financas.sqlite-wal financas:/data/financas.sqlite-wal
docker compose cp G:\Projetos\financas-app\data\financas.sqlite-shm financas:/data/financas.sqlite-shm
docker compose start
```

Em Linux/macOS troca o caminho por `./data/financas.sqlite`.
**Importante (WAL):** copia os três ficheiros (`financas.sqlite`, `-wal`,
`-shm`) com a app parada — os dados recentes vivem no `-wal`; copiar só o
`.sqlite` traz uma base quase vazia. Se `-wal`/`-shm` não existirem, os
dados já estavam consolidados e basta o `.sqlite`.
**UI antiga ou "readonly database"?** Estás a correr um contentor/imagem
antigo ou os ficheiros do volume são root-owned (por exemplo copiados com
`docker cp`). Atualiza e recria — os dados ficam no volume e o entrypoint
corrige o ownership antes de largar para o utilizador `node`:
`docker compose pull && docker compose up -d --force-recreate`
(ou `docker compose up -d --build --force-recreate` no build local),
depois faz hard-refresh no browser (Ctrl+F5).
Variáveis opcionais: copia `.env.example` para `.env` (`API_TOKEN`,
`BACKUP_PASSPHRASE`, `ALLOWED_HOSTS` para Tailscale) — o `.env` real nunca
vai para o Git. Apagar tudo incluindo dados: `docker compose down -v`
(irreversível; faz backup antes).

---

## Telemóvel — PWA via Tailscale

A app é uma **PWA instalável** (Android/Chrome: menu ⋮ → "Instalar app";
iOS/Safari: Partilhar → "Adicionar ao ecrã principal"). O service worker
guarda **só o shell e estáticos** — nunca respostas da API nem dados
financeiros; offline vês a interface sem dados, não dados antigos.

Para acederes do telemóvel aos dados que vivem no teu PC/servidor, usa uma
rede privada — **nunca exponhas a app à internet aberta**:

1. Instala o [Tailscale](https://tailscale.com/) no PC/servidor e no telemóvel,
   na mesma conta (plano pessoal gratuito chega).
2. No PC, com a app em Docker, publica a porta na interface Tailscale em vez
   de só loopback e permite o nome Tailscale do PC no guard. Num `.env`:
   `ALLOWED_HOSTS=o-teu-pc.tailnet.ts.net` e
   `CORS_ORIGIN=https://o-teu-pc.tailnet.ts.net`.
   No `docker-compose.yml`, muda o mapeamento para
   `"100.x.y.z:3001:3001"` (o IP Tailscale do PC) — ou usa
   `tailscale serve` para HTTPS com o nome `*.ts.net`.
3. No telemóvel abre `https://o-teu-pc.tailnet.ts.net` (ou
   `http://100.x.y.z:3001`) e instala a PWA.

O guard continua ativo: só hosts em `ALLOWED_HOSTS` (lista exata, sem
wildcard) ou loopback passam; qualquer outro Host/Origin recebe 403.
Para uma camada extra define `API_TOKEN` — nota que o browser não o envia,
por isso token + PWA no telemóvel não combinam; a autenticação aí é a tua
tailnet. Não faças port-forwarding no router para esta app.

---

## Windows sem Docker — bundle portátil (experimental)

`npm run build && npm run package:windows` gera
`dist-windows/FinancasApp/` (runtime Node + app + `Financas.bat`, dados em
`%APPDATA%\FinancasApp`). Avaliação completa — Smart App Control,
assinatura, Tauri/Electron e o caminho `node:sqlite` — em
[`docs/instalador-windows.md`](docs/instalador-windows.md). Se o Smart App
Control bloquear o arranque, a via garantida continua a ser o Docker;
não desligues o Smart App Control.

---

## Pré-requisitos (só para desenvolvimento sem Docker)

- **Node.js ≥ 24** (CI corre em Node 24) e **npm**.
- Windows, Linux ou macOS.

## Instalação e arranque

Num PC novo, a partir de um clone limpo:

```bash
npm run setup   # instala backend + frontend (npm ci)
npm run dev     # arranca backend (127.0.0.1:3001) + frontend (5173)
```

Abre **`http://localhost:5173`** no browser. Na primeira execução o servidor
cria `data/financas.sqlite` (schema + seed) e aplica migrações seguras e
idempotentes em arranques seguintes, preservando os dados. `DB_PATH` é
resolvido em relação à pasta `backend/`, por isso arrancar de outra pasta
não cria uma base de dados nova noutro sítio.

**Windows:** se o npm bloquear os scripts de instalação nativos, aprova-os
uma vez e repete o arranque:

```powershell
npm --prefix backend approve-scripts better-sqlite3
npm --prefix frontend approve-scripts esbuild
npm run dev
```

Alternativa em dois terminais: `npm --prefix backend run dev` e
`npm --prefix frontend run dev`.

### Comandos (na raiz)

| Comando | O que faz |
|---|---|
| `npm run setup` | Instala dependências do backend e do frontend (`npm ci`) |
| `npm run dev` | Arranca backend + frontend |
| `npm test` | Testes backend, incl. smoke/upgrade da release (`backend/tests/releaseSmoke.test.js`; [checklist manual](docs/release-smoke-checklist.pt.md)) |
| `npm run test:frontend` | Testes do frontend (Vitest: componentes Ui*, seleção em lote, formatação PT-PT/EN) |
| `npm run build` | Build de produção do frontend |

Desencriptar um backup encriptado:

```bash
BACKUP_PASSPHRASE='a-tua-passphrase' node scripts/decrypt-backup.mjs backup.sqlite.enc financas.sqlite
```

### Variáveis de ambiente (opcionais)

Em `backend/.env` (copia de `backend/.env.example`):

```env
HOST=127.0.0.1
PORT=3001
DB_PATH=../data/financas.sqlite
CORS_ORIGIN=http://localhost:5173
# API_TOKEN=...        # recomendado: token local exigido pela API (mín. 16 caracteres)
# BACKUP_PASSPHRASE=... # encripta os backups automáticos (nunca guardada na BD)
```

Com `API_TOKEN`, arranca com o mesmo valor no ambiente para o proxy do Vite
o injetar nos pedidos (o token nunca vai para o browser):

```bash
API_TOKEN='o-teu-token-longo' npm run dev
```

## Atualizar com segurança (pull)

Antes de atualizar uma instalação com dados reais:

1. Faz **backup da base de dados** (Mais → Sistema na app, ou copia
   `data/financas.sqlite` com a app parada).
2. Verifica o estado do clone:

   ```bash
   git fetch origin
   git status -sb
   ```

3. Se houver alterações locais inesperadas, para e resolve-as primeiro —
   não forces o pull por cima delas. Se estiver limpo:

   ```bash
   git pull
   npm run setup
   npm run dev
   ```

As migrações de esquema correm no arranque e são idempotentes, mas o backup
prévio continua a ser a rede de segurança.

> ⚠️ Nunca corras `git add .` neste repositório: ele vive ao lado dos teus
> dados locais. Adiciona ficheiros pelo nome.

---

## Segurança e privacidade

- **Local-first:** o Express escuta em `127.0.0.1` e recusa arrancar com
  `HOST` fora de loopback sem `API_TOKEN` definido. Sem chamadas externas.
- **Guard de acesso local:** todos os pedidos exigem `Host` loopback (anti
  DNS-rebinding), `Origin` do frontend local quando presente (sites abertos
  no browser não conseguem chamar a API) e rejeitam
  `Sec-Fetch-Site: cross-site`. Com `API_TOKEN` definido, o token é exigido
  em todos os pedidos.
- **HTTP e payloads:** `helmet()`, CORS estrito para `CORS_ORIGIN` (sem
  `*`), JSON limitado a 1 MB e uploads limitados (extratos 5 MB com
  extensões permitidas; restauro com limite próprio).
- **Injeção:** queries `better-sqlite3` com prepared statements (`?`),
  ordenação dinâmica por allowlist e sem `v-html` no frontend.
- **Dados em repouso:** pasta `data/` e ficheiro da BD com permissões
  restritas (`0700`/`0600` em POSIX). Por omissão a BD em si **não é
  encriptada**: ativa a encriptação de disco do sistema
  (BitLocker/FileVault/LUKS) ou o **Cofre** opt-in (acima) para a encriptar
  com passphrase + Recovery Key. Com a app aberta e desbloqueada, a BD está
  em memória — malware sob o mesmo utilizador do SO fica fora do âmbito.
- **Git:** o `.gitignore` bloqueia BDs (`*.sqlite`, `/data/`), extratos
  (`*.csv`, `*.xlsx`, `*.xls`, `/uploads/`, `/imports/`) e `.env`, com
  regras de pastas ancoradas à raiz para nunca esconderem código-fonte.
  O CI falha se algum ficheiro de dados pessoais estiver rastreado.
- Só importes extratos exportados por ti dos sites oficiais dos bancos.

## Arquitetura

- **Frontend (`frontend/`):** Vue 3 (`<script setup>`), Vue Router,
  Tailwind CSS, Chart.js e Lucide Icons.
- **Backend (`backend/`):** Node.js + Express, API REST modular por
  `routes/`, `controllers/`, `services/`, `repositories/` e `utils/`.
- **Base de dados:** SQLite local via `better-sqlite3`; valores monetários
  em **cêntimos (`INTEGER`)** para evitar erros de arredondamento; migrações
  seguras e idempotentes no arranque.
- **Módulos:** manifesto em `backend/src/modules/registry.js` e
  `frontend/src/modules/registry.js` (módulos `financas` e `sistema`);
  navegação, rotas e montagem da API são geradas do manifesto e as vistas
  são lazy-loaded (code-splitting por rota). Crescer = adicionar manifesto,
  rotas, serviços e tabelas próprias, sem tocar no núcleo.
- **API:** `/api/*` com alias versionado `/api/v1/*`;
  `GET /api/modules` lista os módulos ativos e os seus endpoints.

```text
financas-app/
├── .github/workflows/ci.yml   # CI: testes, build, scan de dados pessoais
├── .gitignore                 # Isola BD local, extratos e .env
├── data/                      # Criada em runtime (ignorada pelo Git)
├── scripts/                   # dev.mjs (arranque), decrypt-backup.mjs
├── backend/
│   ├── server.js
│   ├── tests/                 # Testes Node (dados sintéticos)
│   └── src/
│       ├── app.js
│       ├── db/                # database.js (migrações), schema.sql, seed.sql
│       ├── middleware/        # Guard de acesso local
│       ├── modules/           # Manifesto de módulos (backend)
│       ├── routes/  controllers/  services/  repositories/  utils/
└── frontend/
    └── src/
        ├── modules/           # Manifesto de módulos (frontend)
        ├── views/             # Dashboard, Movimentos, Perfis, Análise,
        │                      # Planeamento, Património, Objetivos,
        │                      # Investimentos, Créditos, Relatórios, Sistema (em Mais)
        ├── components/  services/  router/  utils/
```

## Testes e CI

- `npm test` corre a suite do backend (Node test runner, dados sintéticos,
  incluindo migração de BD antiga e importação universal por formato).
  `npm run test:frontend` corre a suite Vitest do frontend (só dev,
  versões pinadas exatas, sem addons nativos).
- O CI (`.github/workflows/ci.yml`, Node 24) corre em push para `main` e em
  pull requests: instala e testa o backend, instala e compila o frontend e
  falha se houver dados pessoais rastreados pelo Git. O
  `packaging/ci/ci.yml` preparado também corre os testes frontend; só
  fica ativo quando o dono do repositório o mover para cima de
  `.github/workflows/ci.yml` (a automação não tem permissão de
  workflows).

## Limites honestos

- Preços de investimento são manuais ou importados por CSV — sem cotações
  automáticas (a app não faz chamadas externas).
- O resumo tipo IRS é genérico e não substitui documentos fiscais oficiais.
- Só PDF de extrato Santander é lido automaticamente; PDF de outros bancos é recusado (usa CSV/OFX).
- A base de dados SQLite só é encriptada em repouso com o Cofre opt-in ativo (ver Segurança); esquecer a passphrase do Cofre e a Recovery Key torna os dados irrecuperáveis.
- Backup automático só corre com o servidor ligado.
- Saldo previsto é o total de todas as contas, não por conta.

---

## Licença e contribuições

Open source sob licença [MIT](LICENSE) © David Freitas. Contribuições
bem-vindas — ver [`CONTRIBUTING.md`](CONTRIBUTING.md),
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) e [`SECURITY.md`](SECURITY.md).
Nunca partilhes dados financeiros reais em issues/PRs; usa dados sintéticos.
