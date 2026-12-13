# FinançasApp — Gestão Financeira Pessoal & Acertos de Dívidas

Aplicação web pessoal para consolidar finanças gerais (contas bancárias e dinheiro físico), importar extratos sem duplicados silenciosos, gerir despesas partilhadas/dívidas com terceiros e analisar estatísticas em **Custo Real** vs. **Fluxo de Caixa**.

---

## Stack & Arquitetura

* **Frontend (`/frontend`):** Vue 3 (`<script setup>`), Vue Router, Tailwind CSS, Chart.js e Lucide Icons.
* **Backend (`/backend`):** Node.js + Express (API REST modular por `routes/`, `controllers/`, `services/`, `repositories/` e `utils/`).
* **Base de Dados:** SQLite local via `better-sqlite3`, com todos os valores monetários armazenados em **cêntimos (`INTEGER`)** para evitar erros de arredondamento.

```text
financas-app/
├── .gitignore            # Isola BD local, extratos e ficheiros .env
├── data/                 # Criada automaticamente em runtime (ignorada pelo Git)
├── backend/
│   ├── server.js
│   └── src/
│       ├── app.js
│       ├── db/           # database.js, schema.sql e seed.sql
│       ├── routes/
│       ├── controllers/
│       ├── services/
│       ├── repositories/
│       └── utils/        # Parsers Santander & Revolut, validações
└── frontend/
    └── src/
        ├── views/        # Dashboard, Movimentos, Importar, Pessoas, Estatísticas, Configurações
        ├── components/
        ├── services/
        ├── router/
        └── utils/