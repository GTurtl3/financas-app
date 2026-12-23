// Efeitos de um movimento nos totais, por modo (REAL_COST/CASH_FLOW).
// Fonte única da semântica: as agregações SQL do overview espelham estas
// regras em CASE parametrizado (statsRepository.aggregateOverview).

export function calculateSavingsRate(income, expense) {
  if (income <= 0) return null;
  return Number((((income - expense) / income) * 100).toFixed(1));
}

export function resolveCategoryMetadata(tx, mode) {
  if (tx.type === 'REFUND' && !tx.category_id && tx.linked_category_id) {
    return {
      categoryId: tx.linked_category_id,
      categoryName: tx.linked_category_name,
      categoryColor: tx.linked_category_color,
      categoryType: tx.linked_category_type || 'EXPENSE'
    };
  }

  if (mode === 'CASH_FLOW' && tx.type === 'DEBT_SETTLEMENT' && !tx.category_id) {
    return {
      categoryId: 'DEBT_SETTLEMENT',
      categoryName: 'Acertos de Dívida',
      categoryColor: '#6366F1',
      categoryType: 'BOTH'
    };
  }

  return {
    categoryId: tx.category_id ?? null,
    categoryName: tx.category_name || 'Sem Categoria',
    categoryColor: tx.category_color || '#94A3B8',
    categoryType: tx.category_type || null
  };
}

export function calculateMovementEffect(tx, mode) {
  if (tx.type === 'TRANSFER') {
    return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false, countsAsIncomeCategory: false };
  }
  if (mode === 'CASH_FLOW') {
    const incomeEffect = tx.amount > 0 ? tx.amount : 0;
    const expenseEffect = tx.amount < 0 ? Math.abs(tx.amount) : 0;
    return {
      incomeEffect,
      expenseEffect,
      countsAsExpenseCategory: expenseEffect > 0,
      countsAsIncomeCategory: incomeEffect > 0
    };
  }

  // Modo REAL_COST (padrão) — categorias BOTH entram separadamente em Despesas e Receitas
  if (tx.type === 'INCOME') {
    const incomeEffect = Math.max(0, tx.amount);
    return {
      incomeEffect,
      expenseEffect: 0,
      countsAsExpenseCategory: false,
      countsAsIncomeCategory: incomeEffect > 0
    };
  }

  if (tx.type === 'EXPENSE') {
    if (tx.amount > 0) { // sinal incompatível com o tipo: excluir e sinalizar na auditoria
      return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false, countsAsIncomeCategory: false };
    }
    const realExpense = Math.max(0, Math.abs(tx.amount) - tx.owed_to_me_split);
    return {
      incomeEffect: 0,
      expenseEffect: realExpense,
      countsAsExpenseCategory: realExpense > 0,
      countsAsIncomeCategory: false
    };
  }

  if (tx.type === 'REFUND') {
    if (tx.amount < 0) {
      return { incomeEffect: 0, expenseEffect: 0, countsAsExpenseCategory: false, countsAsIncomeCategory: false };
    }
    const refundAmount = tx.amount;
    return {
      incomeEffect: 0,
      expenseEffect: -refundAmount,
      countsAsExpenseCategory: true,
      countsAsIncomeCategory: false
    };
  }

  // DEBT_SETTLEMENT não conta como receita nem despesa no Custo Real
  return {
    incomeEffect: 0,
    expenseEffect: 0,
    countsAsExpenseCategory: false,
    countsAsIncomeCategory: false
  };
}
