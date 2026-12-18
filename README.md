# FinançasApp — Gestão Financeira Pessoal & Acertos de Dívidas

Aplicação web pessoal e estritamente local para consolidar finanças gerais (contas bancárias e dinheiro físico), automatizar importações sem duplicados silenciosos, associar movimentos a **Pessoas & Entidades**, gerir despesas partilhadas/acertos de dívidas e analisar estatísticas mensais e anuais em **Custo Real** vs. **Fluxo de Caixa**.

---

## Stack & Arquitetura

* **Frontend (`/frontend`):** Vue 3 (`<script setup>`), Vue Router, Tailwind CSS (layout com sidebar fixa), Chart.js e Lucide Icons.
* **Backend (`/backend`):** Node.js + Express (API REST modular por `routes/`, `controllers/`, `services/`, `repositories/` e `utils/`).
* **Base de Dados:** SQLite local via `better-sqlite3`, com todos os valores monetários armazenados em **cêntimos (`INTEGER`)** para evitar erros de arredondamento e migrações seguras de esquema no arranque.

```text
financas-app/
├── .gitignore            # Isola BD local, extratos e ficheiros .env
├── data/                 # Criada automaticamente em runtime (ignorada pelo Git)
├── backend/
│   ├── server.js
│   └── src/
│       ├── app.js
│       ├── db/           # database.js (com migrações seguras), schema.sql e seed.sql
│       ├── routes/
│       ├── controllers/
│       ├── services/
│       ├── repositories/
│       └── utils/        # Parsers Santander & Revolut, validações
└── frontend/
    └── src/
        ├── views/        # Dashboard, Movimentos, Importar, Pessoas & Entidades, Estatísticas, Configurações
        ├── components/
        ├── services/
        ├── router/
        └── utils/
```

---

## Gestor pessoal modular

A app está a evoluir de app de finanças para **gestor pessoal local-first**:
finanças é o primeiro módulo. Cada módulo declara um manifesto
(`backend/src/modules/registry.js` e `frontend/src/modules/registry.js`) com
rotas, navegação e permissões do agente (ler/propor/executar — executar só com
aprovação na UI). Adicionar um módulo é adicionar o seu manifesto, rotas,
serviços e tabelas próprias, sem tocar no núcleo. A API vive em `/api/*` com
alias versionado `/api/v1/*`; `GET /api/modules` lista os módulos ativos.
O frontend faz code-splitting por rota/módulo (vistas lazy-loaded).

## Funcionalidades Implementadas

* **Dashboard:** Património líquido total, saldos por conta (`Santander`, `Revolut`, `Dinheiro`), resumo do mês em Custo Real, últimos movimentos, botão **Auto-Organizar Tudo** e alertas para Quarentena / movimentos por categorizar.
* **Importação & Quarentena:**
  * Parsers dedicados para **Santander** (`.xls`, `.xlsx`, `.csv`) e **Revolut** (`.csv`, `.xlsx`), ignorando movimentos `PENDING` da Revolut e marcando carregamentos `Topup` / *Pockets* como `TRANSFER`.
  * Deteção de sobreposições entre extratos por hash (`external_hash` com índice de ocorrência) e semelhança (±2 dias), enviando suspeitos para **Quarentena** com vista lado a lado e proteção anti-duplicados na própria Quarentena (`PENDING` / `IGNORED`).
  * Execução automática do motor de organização no final de cada importação.
* **Movimentos, Automação & Limpeza de Backlog:**
  * Criação manual, edição, filtros combinados, ordenação segura por Data/Descrição/Valor, categorização inline, transferências internas e ligação de pares existentes (`Transferência Interna` ou `Despesa ↔ Reembolso`).
  * **Ações em Massa (*Bulk Actions*):** seleção múltipla com checkboxes para atribuir categoria, tipo ou desassociar perfil numa única transação SQLite.
  * **Categorização Rápida por Entidade (Backlog):** agrupamento automático de movimentos sem categoria por entidade normalizada para limpar centenas de movimentos com criação opcional de regra e entidade.
  * **Regras em 1 Clique & Dicionário PT:** sugestão imediata de regra ao categorizar inline + auto-categorização de entidades comuns portuguesas (supermercados, transportes, restauração, subscrições, serviços, taxas/comissões).
  * **Auto-Organizar Tudo & Auto-ligar Transferências:** aplica regras, categoriza entidades conhecidas, cria perfis de pessoas detetados, associa movimentos aos perfis correspondentes (por keyword mais específica, ignorando comissões/imposto de selo) e emparelha transferências internas entre contas diferentes (±2 dias).
* **Pessoas & Entidades, Dívidas & Acertos:**
  * Perfis tipificados (`Pessoa` ou `Entidade`) com **deteção automática e criação em lote** a partir dos extratos.
  * **Associação Direta de Movimentos:** ligação direta e em lote via `transactions.person_id` (sem criar dívidas nem alterar para `DEBT_SETTLEMENT`), com métricas de Total Gasto, Total Recebido, Balanço Líquido e edição/desassociação direta no perfil.
  * **Dívidas & Acertos:** divisão de transações bancárias por uma ou várias pessoas, dívidas avulsas, acertos em **Dinheiro** (com opção de refletir na conta `Dinheiro`) ou ligados a **Transferências Bancárias**, sugestões automáticas via `match_keywords` (filtrando taxas/comissões) e **acertos em lote** das sugestões selecionadas.
* **Estatísticas Mensais & Anuais (Chart.js):**
  * Toggle entre **Custo Real** (desconta divisões devidas por terceiros, reembolsos e acertos de dívida) e **Fluxo de Caixa**.
  * Vistas **Mensal (12 meses por ano)**, **Anual (comparação entre anos)** e **Personalizada**, com gráfico misto (Receitas, Despesas e Poupança Líquida) e *drill-down* clicável na tabela para filtrar Despesas por Categoria.
* **Tags & Regras 2.0 (v3):**
  * Tags transversais (`#MBWAY`, `#Fixo`, `#Férias`, `#Reembolsável` por omissão) ligadas a movimentos e a regras; filtros por perfil/tag, ação em massa para adicionar tags e rankings no dashboard (top perfis/categorias/tags).
  * Categorias com tipo `BOTH` (despesa e receita, ex.: Viagens) com migração segura e idempotente de bases de dados existentes.
  * Regras de auto-categorização não-destrutivas que podem atribuir categoria, tipo, perfil e tags.
* **Navegação v3 & Centro de Manutenção:**
  * 4 destinos diários (Início, Movimentos, Perfis, Análise) + **Manutenção** (Importar & Quarentena, Limpeza & Automação, Estrutura, Backup); rotas antigas `/importar` e `/configuracoes` redirecionam para lá.
  * Barra inferior mobile com botão rápido **+** para registar movimento e cartões de movimento em ecrãs pequenos.
* **Planeamento (Fase 2):** subscrições/pagamentos recorrentes (periodicidade, conta/categoria/tag/perfil), faturas por pagar com prazo/estado, previsão de tesouraria 30/90 dias com saldo mínimo e alertas, e reconciliação sugerida com movimentos importados (confirmação manual, ambiguidade assinalada).
* **Orçamentos (Fase 3):** limite mensal por categoria ou tag, progresso com alertas a 80%/100%, "podes gastar X/dia até ao fim do mês" e rollover opcional do mês anterior (separador Orçamentos no Planeamento).
* **Importação robusta (Fase 4):** reconciliação do saldo do extrato com o saldo da conta após importar, duplicados por similaridade de descrição (menos falsos positivos), sugestões de regras a partir de movimentos repetidos sem categoria (só aplicadas com confirmação) e substituição de `xlsx@0.18.5` por `@e965/xlsx` (mantém .xls/.xlsx; `npm audit` backend a 0).
* **Relatórios e simuladores:** relatório mensal/anual (receitas, despesas, saldo, taxa de poupança, por categoria/conta, top despesas), export CSV local, resumo tipo IRS genérico (não fiscal oficial), simulador de juros compostos/poupança mensal e custo anual das subscrições.
* **Empréstimos/créditos:** capital, taxa, prazo, tabela de amortização (prestação constante), custo total/juros, pagamentos ligáveis a movimentos e saldo em dívida no património.
* **Investimentos:** posições (ativo, quantidade, custo médio), preços manuais/importados por CSV colado (sem chamadas externas), rentabilidade, dividendos e retorno total; valor entra no património líquido.
* **Objetivos de poupança:** meta, prazo, contribuições ligáveis a movimentos/conta, progresso, ritmo mensal, previsão de data e valor mensal necessário.
* **Património líquido:** contas + bens + investimentos − passivos − dívidas/créditos, itens manuais e snapshots com gráfico de evolução.
* **Importação universal:** qualquer banco/cartão/dinheiro (contas genéricas com moeda), formatos CSV/TSV, XLS/XLSX, OFX/QFX, QIF e MT940, com deteção automática (codificação, separador, cabeçalho, colunas data/descrição/valor/saldo/débito/crédito, formato de data/decimal e sinal), pontuação de confiança, pré-visualização com mapeamento editável e perfis guardados reutilizáveis (Santander/Revolut incluídos). Quarentena, anti-duplicados e `balance_check` aplicam-se a todas as origens. PDF é apenas assistido: a app avisa e não importa às cegas (extração assistida fica para fase futura).
* **Segurança/confiança (Fase 5):** backup automático agendável (intervalo configurável, corre com o servidor ligado, mantém 10; encriptado se `BACKUP_PASSPHRASE` estiver no ambiente — nunca guardada na BD), restauro pela UI com confirmação e backup pré-restauro automático, registo de auditoria local e desfazer eliminação de movimentos.
* **Insights (Fase 6):** deteção de subida de preço em recorrentes (último pagamento vs mediana anterior), despesa anómala por categoria vs mediana de 6 meses, relatório anual + exportação CSV local (genérica, não é documento fiscal oficial) e custo por pessoa/entidade ao longo do tempo — secção Insights na Análise.
* **Backup em 1 Clique:**
  * Exportação consistente a quente da base de dados SQLite (`financas-backup-YYYY-MM-DD.sqlite`) no **Centro de Manutenção**, opcionalmente **encriptada com passphrase** (`.sqlite.enc`, AES-256-GCM + scrypt).

---

## Pré-requisitos

* **Node.js** `v20+`
* **npm**

---

## Instalação e Arranque Local

Num PC novo, a partir de um clone limpo (o GitHub só tem código; os dados
nascem e ficam neste computador):

```bash
npm run setup   # instala backend + frontend (npm ci)
npm run dev     # arranca backend (127.0.0.1:3001) + frontend (5173)
```

Acede no browser a **`http://localhost:5173`**. Na primeira execução o
servidor cria `data/financas.sqlite` (schema + contas/categorias base);
`DB_PATH` é resolvido em relação à pasta `backend/`, por isso arrancar de
outra pasta não cria uma base de dados nova noutro sítio.

Variáveis opcionais em `backend/.env` (copia de `backend/.env.example`):

```env
HOST=127.0.0.1
PORT=3001
DB_PATH=../data/financas.sqlite
CORS_ORIGIN=http://localhost:5173
# API_TOKEN=...   # recomendado: token local exigido pela API (mín. 16 caracteres)
```

Com `API_TOKEN`, arranca com o mesmo valor no ambiente para o proxy do Vite
o injetar nos pedidos (o token nunca vai para o browser):

```bash
API_TOKEN='o-teu-token-longo' npm run dev
```

Testes e build: `npm test` (backend) e `npm run build` (frontend).
Desencriptar um backup: `BACKUP_PASSPHRASE='...' node scripts/decrypt-backup.mjs backup.sqlite.enc financas.sqlite`.

---

## Segurança, Hardening & Privacidade

* **Modelo:** o GitHub guarda só código base. A base de dados, os extratos e
  os backups vivem apenas neste computador; a app não faz chamadas externas.
* **Isolamento Local & Rede:** o Express escuta em `127.0.0.1` e recusa
  arrancar com `HOST` fora de loopback sem `API_TOKEN` definido.
* **Guard de acesso local:** todos os pedidos exigem `Host` loopback
  (anti DNS-rebinding), `Origin` do frontend local quando presente
  (sites abertos no browser não conseguem chamar a API) e rejeitam
  `Sec-Fetch-Site: cross-site`. Com `API_TOKEN` definido, o token é exigido
  em todos os pedidos.
* **Proteção HTTP & Payloads:** `helmet()`, CORS estrito para `CORS_ORIGIN`
  (sem `*`), limite de `1mb` em JSON e upload de `5 MB` só para
  `.csv`, `.xls` e `.xlsx`.
* **Prevenção de Injeção (OWASP):** queries `better-sqlite3` com *prepared
  statements* (`?`), ordenação dinâmica por *allowlist* e sem `v-html` no frontend.
* **Dados em repouso:** a pasta `data/` e o ficheiro da BD são criados com
  permissões restritas (`0700`/`0600` em POSIX). A BD em si não é encriptada:
  ativa a encriptação de disco do sistema (BitLocker/FileVault/LUKS) e usa
  passphrase nos backups que saírem deste computador.
* **Privacidade no GitHub:** o `.gitignore` bloqueia BDs (`*.sqlite`, `/data/`),
  extratos (`*.csv`, `*.xlsx`, `*.xls`, `/uploads/`, `/imports/`) e `.env`.
  As regras de pastas são ancoradas à raiz para nunca esconderem código-fonte
  (foi assim que `frontend/src/components/imports/` ficou fora do Git uma vez).
  O CI falha se algum ficheiro de dados pessoais estiver rastreado.
* **Risco residual conhecido:** o parser Excel usa `xlsx@0.18.5` (última versão
  no npm). Só importes extratos exportados por ti dos sites oficiais dos bancos.

## Design & Acessibilidade

- Design system com tokens semânticos (cores, tipografia, raios, sombras) em
  `frontend/src/style.css` + `frontend/tailwind.config.js`; componentes usam
  classes semânticas (`bg-surface`, `text-muted`, `bg-primary`, …), nunca cores
  da paleta diretamente.
- Tema claro e escuro automáticos via `prefers-color-scheme` (sem toggle nem
  dependências; fonte do sistema, sem CDN).
- Contraste WCAG 2.2 AA, foco visível, labels associados, `aria-current` na
  navegação, modais com `role="dialog"` e tecla Escape, alvos de toque
  >= 40px, layout responsivo com navegação móvel e
  `prefers-reduced-motion` respeitado.
- Valores monetários com dígitos tabulares e sinal explícito (+/−).
