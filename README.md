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
* **Backup em 1 Clique:**
  * Exportação consistente a quente da base de dados SQLite (`financas-backup-YYYY-MM-DD.sqlite`) diretamente nas **Configurações**.

---

## Pré-requisitos

* **Node.js** `v18.18+` ou `v20+`
* **npm**

---

## Instalação e Arranque Local

### 1. Backend (API REST — `127.0.0.1:3001`)

```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

> Na primeira execução, o servidor cria automaticamente a pasta `data/`, gera `data/financas.sqlite` a partir de `src/db/schema.sql` (aplicando migrações seguras em bases existentes) e popula contas e categorias iniciais via `src/db/seed.sql`.

Variáveis em `backend/.env`:

```env
HOST=127.0.0.1
PORT=3001
DB_PATH=../data/financas.sqlite
CORS_ORIGIN=http://localhost:5173
```

### 2. Frontend (Vue 3 + Vite — Porta `5173`)

Num segundo terminal:

```bash
cd frontend
npm install
npm run dev
```

Acede no browser a **`http://localhost:5173`** (o Vite encaminha automaticamente os pedidos `/api/*` para `http://127.0.0.1:3001`).

---

## Segurança, Hardening & Privacidade

* **Isolamento Local & Rede:** O servidor Express escuta estritamente em `127.0.0.1` (`HOST`), impedindo exposição da API sem autenticação na rede local/Wi-Fi.
* **Proteção HTTP & Payloads:** Configurado com `helmet()`, CORS estrito apenas para `CORS_ORIGIN` (sem `*`), limite de `1mb` em payloads JSON e upload limitado a `5 MB` apenas para extensões `.csv`, `.xls` e `.xlsx`.
* **Prevenção de Injeção (OWASP):** Todas as queries `better-sqlite3` usam *prepared statements* (`?`), a ordenação dinâmica usa uma *allowlist* fixa de colunas SQL e o frontend não utiliza `v-html`.
* **Privacidade no GitHub:** O `.gitignore` bloqueia o envio de bases de dados SQLite (`*.db`, `*.sqlite`, `*.sqlite3`, `data/`), extratos (`*.csv`, `*.xlsx`, `*.xls`, `uploads/`, `imports/`) e ficheiros `.env`. Antes de qualquer `git push`, confirma com `git status` que apenas o código-fonte, `schema.sql` e `seed.sql` estão rastreados.
