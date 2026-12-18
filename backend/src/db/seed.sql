-- Conta inicial base. Bancos NÃO são pré-criados: a conta é detetada a
-- partir do extrato importado e criada com confirmação do utilizador.
-- (BDs existentes nunca são alteradas por este seed.)
INSERT OR IGNORE INTO accounts (name, type, parser_type, initial_balance) VALUES
  ('Dinheiro', 'CASH', 'MANUAL', 0);

-- Categorias Base de Despesa
INSERT OR IGNORE INTO categories (name, type, color, icon) VALUES
  ('Supermercado', 'EXPENSE', '#10B981', 'shopping-cart'),
  ('Restauração', 'EXPENSE', '#F59E0B', 'utensils'),
  ('Transportes', 'EXPENSE', '#3B82F6', 'car'),
  ('Casa & Serviços', 'EXPENSE', '#8B5CF6', 'home'),
  ('Saúde', 'EXPENSE', '#EF4444', 'heart-pulse'),
  ('Lazer & Subscrições', 'EXPENSE', '#EC4899', 'film'),
  ('Compras', 'EXPENSE', '#06B6D4', 'shopping-bag'),
  ('Viagens', 'BOTH', '#14B8A6', 'plane'),
  ('Outros (Despesa)', 'EXPENSE', '#64748B', 'tag');

-- Categorias Base de Receita
INSERT OR IGNORE INTO categories (name, type, color, icon) VALUES
  ('Salário', 'INCOME', '#22C55E', 'briefcase'),
  ('Rendimentos Extra', 'INCOME', '#84CC16', 'trending-up'),
  ('Outros (Receita)', 'INCOME', '#64748B', 'plus-circle');

-- Tags Iniciais Base (sem '#' guardado na BD)
INSERT OR IGNORE INTO tags (name, color) VALUES
  ('MBWAY', '#EF4444'),
  ('Fixo', '#3B82F6'),
  ('Férias', '#14B8A6'),
  ('Reembolsável', '#F59E0B');