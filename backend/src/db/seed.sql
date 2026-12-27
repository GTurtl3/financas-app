-- Conta inicial base. Bancos NÃO são pré-criados: a conta é detetada a
-- partir do extrato importado e criada com confirmação do utilizador.
-- (BDs existentes nunca são alteradas por este seed: taxonomia limpa
-- de 14 categorias só em instalações novas, zero renomeações.)
INSERT OR IGNORE INTO accounts (name, type, parser_type, initial_balance) VALUES
  ('Dinheiro', 'CASH', 'MANUAL', 0);

-- Taxonomia base: 23 categorias planas PT-PT (tags são a subdimensão).
-- Transferências próprias/pass-through/duplicados são tipos económicos,
-- nunca categorias; transferências entre pessoas/reembolsos/poupança/
-- crédito são categorias reais BOTH (entrada e saída).
INSERT OR IGNORE INTO categories (name, type, color, icon) VALUES
  ('Supermercado', 'EXPENSE', '#10B981', 'shopping-cart'),
  ('Restaurantes e Cafés', 'EXPENSE', '#F59E0B', 'utensils'),
  ('Casa e Serviços', 'EXPENSE', '#8B5CF6', 'home'),
  ('Telecomunicações e Subscrições', 'EXPENSE', '#EC4899', 'wifi'),
  ('Transportes', 'EXPENSE', '#3B82F6', 'car'),
  ('Saúde', 'EXPENSE', '#EF4444', 'heart-pulse'),
  ('Compras e Vestuário', 'EXPENSE', '#06B6D4', 'shopping-bag'),
  ('Lazer e Viagens', 'EXPENSE', '#14B8A6', 'plane'),
  ('Educação', 'EXPENSE', '#6366F1', 'book-open'),
  ('Impostos e Taxas Bancárias', 'EXPENSE', '#64748B', 'percent'),
  ('Levantamentos e Dinheiro', 'EXPENSE', '#78716C', 'banknote'),
  ('Salário e Trabalho', 'INCOME', '#22C55E', 'briefcase'),
  ('Outros Rendimentos', 'INCOME', '#84CC16', 'trending-up'),
  ('Transferências entre Pessoas', 'BOTH', '#0EA5E9', 'users'),
  ('Reembolsos e Partilhas', 'BOTH', '#F97316', 'hand-coins'),
  ('Poupança e Investimento', 'BOTH', '#059669', 'piggy-bank'),
  ('Crédito e Dívidas', 'BOTH', '#DC2626', 'landmark'),
  ('Educação e Formação', 'EXPENSE', '#6366F1', 'graduation-cap'),
  ('Alimentação e Supermercado', 'EXPENSE', '#10B981', 'shopping-cart'),
  ('Trabalho e Negócio', 'BOTH', '#0F766E', 'briefcase-business'),
  ('Viagens', 'EXPENSE', '#0284C7', 'plane'),
  ('Animais', 'EXPENSE', '#A16207', 'paw-print'),
  ('Outros / Por Rever', 'BOTH', '#94A3B8', 'tag');

-- Tags transversais base (sem '#' guardado na BD)
INSERT OR IGNORE INTO tags (name, color) VALUES
  ('Fixo', '#3B82F6'),
  ('Subscrição', '#EC4899'),
  ('Estrangeiro', '#F97316'),
  ('Viagem', '#14B8A6'),
  ('Trabalho', '#6366F1'),
  ('Reembolsável', '#F59E0B'),
  ('IRS', '#64748B'),
  ('MBWAY', '#EF4444'),
  ('Dinheiro', '#78716C'),
  ('Imprevisto', '#DC2626');
