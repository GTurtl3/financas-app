// Tradução de strings/códigos vindos do backend (avisos de preview, motivos
// de match, ações de auditoria, tipos, disclaimer IRS). O backend fala
// PT-PT/códigos; aqui mapeamos o conhecido para chaves i18n e fazemos
// fallback para t(texto) — se o texto exato existir nos dicionários,
// traduz; senão mostra o original (nunca esconde informação).
import { t } from '../i18n/index.js';

const KNOWN = {
  // Tipos de movimento (ReportsView row.type e afins)
  EXPENSE: 'Despesa',
  INCOME: 'Receita',
  TRANSFER: 'Transferência',
  REFUND: 'Reembolso',
  DEBT_SETTLEMENT: 'Acerto Dívida',
  // Ações de auditoria/importação
  create: 'Criar',
  update: 'Editar',
  delete: 'Eliminar',
  import: 'Importar',
  resolve: 'Resolver',
  undo: 'Anular',
  merge: 'Juntar',
  categorize: 'Categorizar',
  link: 'Associar',
  // Motivos de match conhecidos
  exact_amount: 'Valor exato',
  same_amount: 'Mesmo valor',
  same_date: 'Mesma data',
  similar_description: 'Descrição semelhante',
  same_description: 'Mesma descrição',
  same_account: 'Mesma conta',
  recurring: 'Recorrente',
  duplicate: 'Possível duplicado',
  'Sentido compatível com o saldo pendente': 'Sentido compatível com o saldo pendente',
  'Valor exato do saldo líquido': 'Valor exato do saldo líquido',
  'Valor exato de uma dívida em aberto': 'Valor exato de uma dívida em aberto',
  'Valor compatível com acerto parcial': 'Valor compatível com acerto parcial'
};

export function backendText(value) {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  if (KNOWN[text]) return t(KNOWN[text]);
  const keyword = text.match(/^Palavra-chave encontrada: "(.+)"$/);
  if (keyword) return t('Palavra-chave encontrada: "{0}"', [keyword[1]]);
  // Códigos snake_case desconhecidos: mostrar legível, sem inventar tradução.
  if (/^[a-z][a-z0-9_]*$/.test(text) && text.includes('_')) {
    const readable = text.replaceAll('_', ' ');
    const translated = t(readable);
    return translated !== readable ? translated : readable;
  }
  return t(text);
}

export function backendTextList(values) {
  if (!Array.isArray(values)) return backendText(values);
  return values.map((value) => backendText(value)).filter(Boolean).join(' · ');
}
