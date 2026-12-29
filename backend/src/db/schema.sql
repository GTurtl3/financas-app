-- Configuração Inicial
PRAGMA foreign_keys = ON;

-- 1. Contas Financeiras (valores monetários em cêntimos)
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('BANK', 'REVOLUT', 'CASH', 'CARD', 'OTHER')),
  parser_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (parser_type IN ('SANTANDER', 'REVOLUT', 'MANUAL', 'GENERIC')),
  initial_balance INTEGER NOT NULL DEFAULT 0,
  statement_balance INTEGER,
  statement_balance_date TEXT,
  statement_balance_max_tx_id INTEGER,
  currency TEXT NOT NULL DEFAULT 'EUR',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Categorias (EXPENSE, INCOME ou BOTH)
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'BOTH')),
  color TEXT NOT NULL DEFAULT '#64748B',
  icon TEXT NOT NULL DEFAULT 'tag',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. Regras de Auto-categorização 2.0 (Categoria + Tipo + Perfil + Tags)
CREATE TABLE IF NOT EXISTS categorization_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword TEXT NOT NULL,
  match_type TEXT NOT NULL DEFAULT 'CONTAINS' CHECK (match_type IN ('CONTAINS', 'EXACT', 'STARTS_WITH')),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  auto_type TEXT CHECK (auto_type IN ('EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')),
  account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
  priority INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1,
  origin TEXT NOT NULL DEFAULT 'MANUAL' CHECK (origin IN ('MANUAL', 'LEARNED')),
  auto_apply_enabled INTEGER NOT NULL DEFAULT 1,
  allow_large_amount INTEGER NOT NULL DEFAULT 0,
  applied_count INTEGER NOT NULL DEFAULT 0,
  corrected_count INTEGER NOT NULL DEFAULT 0,
  paused_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 4. Movimentos Financeiros (amount em cêntimos: negativo = saída, positivo = entrada)
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT NOT NULL,
  notes TEXT,
  type TEXT NOT NULL CHECK (type IN ('EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')),
  linked_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  external_hash TEXT,
  source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('IMPORT', 'MANUAL')),
  payment_method TEXT,
  normalized_key TEXT,
  classification_source TEXT NOT NULL DEFAULT 'unclassified',
  confidence INTEGER NOT NULL DEFAULT 0,
  is_locked INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'needs_review',
  detected_kind TEXT CHECK (detected_kind IS NULL OR detected_kind IN ('OWN_INTERNAL_TRANSFER','REIMBURSEMENT','THIRD_PARTY_PASSTHROUGH','SALARY_INCOME','MERCHANT_EXPENSE','DUPLICATE','RECURRING','BANK_FEE_INTEREST','ATM_WITHDRAWAL')),
  classification_reason TEXT,
  auto_run_id INTEGER REFERENCES automation_runs(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

-- 5. Quarentena de Importação (evita duplicados entre extratos e na própria quarentena)
CREATE TABLE IF NOT EXISTS import_quarantine (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT NOT NULL,
  suggested_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  suggested_type TEXT NOT NULL DEFAULT 'EXPENSE' CHECK (suggested_type IN ('EXPENSE', 'INCOME', 'TRANSFER', 'REFUND', 'DEBT_SETTLEMENT')),
  matched_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT 'POTENTIAL_DUPLICATE' CHECK (reason IN ('EXACT_HASH', 'SIMILAR_MOVEMENT')),
  external_hash TEXT NOT NULL,
  raw_data TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'IGNORED', 'IMPORTED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);

-- 6. Pessoas e Entidades
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'PERSON' CHECK (type IN ('PERSON', 'ENTITY')),
  match_keywords TEXT,
  notes TEXT,
  default_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  entity_role TEXT NOT NULL DEFAULT 'STANDARD' CHECK (entity_role IN ('STANDARD','EMPLOYER','WALLET_TOPUP','BANK_INSTITUTION','FAMILY_SHARED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 7. Dívidas (divisões de movimentos ou avulsas; amount em cêntimos sempre > 0)
CREATE TABLE IF NOT EXISTS debts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  direction TEXT NOT NULL CHECK (direction IN ('OWED_TO_ME', 'I_OWE')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  description TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PARTIAL', 'SETTLED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 8. Acertos / Pagamentos de Dívidas (amount em cêntimos sempre > 0)
CREATE TABLE IF NOT EXISTS debt_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  debt_id INTEGER REFERENCES debts(id) ON DELETE SET NULL,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  direction TEXT NOT NULL CHECK (direction IN ('I_PAID', 'PAID_ME')),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('BANK_TRANSFER', 'CASH')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  notes TEXT,
  original_transaction_type TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Índices para Performance e Verificação de Duplicados
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
CREATE INDEX IF NOT EXISTS idx_transactions_hash ON transactions(external_hash);
CREATE INDEX IF NOT EXISTS idx_quarantine_hash_status ON import_quarantine(external_hash, status);
CREATE INDEX IF NOT EXISTS idx_quarantine_account_status ON import_quarantine(account_id, status);
CREATE INDEX IF NOT EXISTS idx_debts_person_status ON debts(person_id, status);
CREATE INDEX IF NOT EXISTS idx_settlements_person ON debt_settlements(person_id);
CREATE INDEX IF NOT EXISTS idx_transactions_date_id ON transactions(date, id);
CREATE INDEX IF NOT EXISTS idx_transactions_account_amount ON transactions(account_id, amount);
CREATE INDEX IF NOT EXISTS idx_transactions_uncategorized ON transactions(category_id, type) WHERE category_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_transactions_person_amount ON transactions(person_id, amount) WHERE person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_debts_transaction_direction ON debts(transaction_id, direction, amount);
CREATE INDEX IF NOT EXISTS idx_quarantine_status ON import_quarantine(status);

-- 9. Tags / Etiquetas (Dimensão transversal: #MBWAY, #Fixo, #Férias, etc.)
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#6366F1',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 10. Ligação M:N entre Movimentos e Tags
CREATE TABLE IF NOT EXISTS transaction_tags (
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (transaction_id, tag_id)
);

-- 11. Ligação M:N entre Regras 2.0 e Tags
CREATE TABLE IF NOT EXISTS categorization_rule_tags (
  rule_id INTEGER NOT NULL REFERENCES categorization_rules(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (rule_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_transaction_tags_tag ON transaction_tags(tag_id);
CREATE INDEX IF NOT EXISTS idx_rule_tags_tag ON categorization_rule_tags(tag_id);
-- 12. Pagamentos recorrentes / subscrições (Fase 2)
CREATE TABLE IF NOT EXISTS recurring_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL,
  periodicity TEXT NOT NULL DEFAULT 'MONTHLY' CHECK (periodicity IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
  interval_count INTEGER NOT NULL DEFAULT 1 CHECK (interval_count >= 1),
  next_due_date TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  match_keywords TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 13. Faturas / contas por pagar (Fase 2)
CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'CANCELLED')),
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  tag_id INTEGER REFERENCES tags(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  recurring_id INTEGER REFERENCES recurring_payments(id) ON DELETE SET NULL,
  paid_transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_recurring_next_due ON recurring_payments(next_due_date);
CREATE INDEX IF NOT EXISTS idx_bills_due_status ON bills(due_date, status);

-- 14. Orçamentos mensais por categoria ou tag (Fase 3)
CREATE TABLE IF NOT EXISTS budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE,
  monthly_limit INTEGER NOT NULL CHECK (monthly_limit > 0),
  rollover_enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((category_id IS NOT NULL) <> (tag_id IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_category ON budgets(category_id) WHERE category_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_tag ON budgets(tag_id) WHERE tag_id IS NOT NULL;

-- 15. Auditoria local + definições (Fase 5)
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  details TEXT,
  after_json TEXT,
  undone_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- 16. Perfis de importação guardados pelo utilizador (importação universal)
CREATE TABLE IF NOT EXISTS import_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  format TEXT NOT NULL DEFAULT 'delimited',
  mapping TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 17. Património líquido: bens/passivos manuais + snapshots (PR património)
CREATE TABLE IF NOT EXISTS net_worth_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ASSET', 'LIABILITY')),
  category TEXT NOT NULL DEFAULT 'OTHER',
  value_cents INTEGER NOT NULL DEFAULT 0 CHECK (value_cents >= 0),
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS net_worth_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  accounts_cents INTEGER NOT NULL DEFAULT 0,
  assets_cents INTEGER NOT NULL DEFAULT 0,
  investments_cents INTEGER NOT NULL DEFAULT 0,
  liabilities_cents INTEGER NOT NULL DEFAULT 0,
  debts_cents INTEGER NOT NULL DEFAULT 0,
  owed_to_me_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 18. Objetivos de poupança + contribuições (ligáveis a movimentos/conta)
CREATE TABLE IF NOT EXISTS savings_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  target_cents INTEGER NOT NULL CHECK (target_cents > 0),
  deadline TEXT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS goal_contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents != 0),
  date TEXT NOT NULL,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_goal_contributions_goal ON goal_contributions(goal_id, date);

-- 19. Investimentos: posições + dividendos (preços manuais/importados, sem rede)
CREATE TABLE IF NOT EXISTS investment_positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  asset_type TEXT NOT NULL DEFAULT 'STOCK',
  quantity_milli INTEGER NOT NULL DEFAULT 0 CHECK (quantity_milli >= 0),
  avg_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (avg_cost_cents >= 0),
  current_price_cents INTEGER NOT NULL DEFAULT 0 CHECK (current_price_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'EUR',
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investment_dividends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id INTEGER NOT NULL REFERENCES investment_positions(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  date TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 20. Empréstimos/créditos + pagamentos (ligáveis a movimentos)
CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  principal_cents INTEGER NOT NULL CHECK (principal_cents > 0),
  annual_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (annual_rate_bps >= 0),
  term_months INTEGER NOT NULL CHECK (term_months > 0),
  start_date TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS loan_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  principal_cents INTEGER NOT NULL DEFAULT 0,
  interest_cents INTEGER NOT NULL DEFAULT 0,
  transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_loan_payments_loan ON loan_payments(loan_id, date);

-- 18. Revisão de duplicados/recorrentes: dispensas persistentes do utilizador
CREATE TABLE IF NOT EXISTS duplicate_dismissals (
  transaction_a_id INTEGER NOT NULL,
  transaction_b_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (transaction_a_id, transaction_b_id),
  CHECK (transaction_a_id < transaction_b_id)
);

CREATE TABLE IF NOT EXISTS recurring_dismissals (
  keyword TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 21. Checkpoints de saldo de extrato por conta (histórico; accounts.statement_*
-- é o espelho do mais recente para os cálculos de saldo existentes)
CREATE TABLE IF NOT EXISTS account_balance_checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  balance_cents INTEGER NOT NULL,
  checkpoint_date TEXT,
  max_tx_id INTEGER,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('migration', 'statement', 'manual')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_checkpoints_unique
  ON account_balance_checkpoints(account_id, balance_cents,
    COALESCE(checkpoint_date, ''), COALESCE(max_tx_id, -1));
CREATE INDEX IF NOT EXISTS idx_checkpoints_account_date
  ON account_balance_checkpoints(account_id, checkpoint_date, id);

-- 22. Motor de correspondências (PR1, migração v3). Uma só fonte de efeito
-- por movimento: links registam correspondência; a dedução nos totais é de
-- uma única camada, com SUM(allocated_cents) <= ABS(amount) da origem.
CREATE TABLE IF NOT EXISTS automation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trigger_source TEXT NOT NULL CHECK (trigger_source IN ('IMPORT', 'MANUAL_RUN', 'GROUP_DECISION')),
  mode TEXT NOT NULL DEFAULT 'BALANCED' CHECK (mode IN ('CONSERVATIVE', 'BALANCED', 'AGGRESSIVE')),
  status TEXT NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'UNDONE')),
  summary_json TEXT NOT NULL DEFAULT '{}',
  total_affected INTEGER NOT NULL DEFAULT 0,
  exceptions_count INTEGER NOT NULL DEFAULT 0,
  audit_log_id INTEGER REFERENCES audit_log(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  undone_at TEXT
);
CREATE TABLE IF NOT EXISTS entity_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  normalized_pattern TEXT NOT NULL UNIQUE,
  match_type TEXT NOT NULL DEFAULT 'EXACT' CHECK (match_type IN ('EXACT', 'STARTS_WITH', 'IBAN')),
  hits_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS transaction_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_type TEXT NOT NULL CHECK (link_type IN ('INTERNAL_TRANSFER', 'REIMBURSEMENT', 'PASSTHROUGH', 'SPLIT_TRANSFER', 'FEE_OF')),
  source_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  target_tx_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  allocated_cents INTEGER NOT NULL CHECK (allocated_cents > 0),
  confidence INTEGER NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('AUTO', 'CONFIRMED', 'REJECTED')),
  reason_json TEXT,
  auto_run_id INTEGER REFERENCES automation_runs(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(link_type, source_tx_id, target_tx_id),
  CHECK (source_tx_id <> target_tx_id)
);
CREATE TABLE IF NOT EXISTS classification_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  normalized_key TEXT NOT NULL,
  detected_kind TEXT,
  previous_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  new_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  previous_source TEXT,
  previous_confidence INTEGER CHECK (previous_confidence IS NULL OR previous_confidence BETWEEN 0 AND 100),
  rule_id INTEGER REFERENCES categorization_rules(id) ON DELETE SET NULL,
  person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
  feedback_type TEXT NOT NULL CHECK (feedback_type IN ('CONFIRMED', 'CORRECTED', 'REJECTED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_tx_links_source ON transaction_links(source_tx_id, status);
CREATE INDEX IF NOT EXISTS idx_tx_links_target ON transaction_links(target_tx_id, status);
CREATE INDEX IF NOT EXISTS idx_tx_links_type_status ON transaction_links(link_type, status);
CREATE INDEX IF NOT EXISTS idx_feedback_rule_created ON classification_feedback(rule_id, created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_key ON classification_feedback(normalized_key);


CREATE TABLE IF NOT EXISTS category_recommendation_dismissals (
  semantic_key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
