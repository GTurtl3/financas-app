// Redação de logs (checklist S9): mensagens de erro podem trazer IBANs,
// tokens ou referências bancárias vindas de extratos — nunca para o log.
const PATTERNS = [
  /\b[A-Z]{2}\d{2}(?:[ ]?\d{4}){3,7}(?:[ ]?\d{1,4})?\b/g, // IBAN com/sem espaços
  /\bfin_[A-Za-z0-9_-]+/g, // tokens API
  /\bBearer\s+[A-Za-z0-9._-]+/gi,
  /\b(?:pin|passphrase|password|token|secret|cookie)\s*[:=]\s*\S+/gi,
  /\b\d{9,}\b/g // referências/contas longas
];

export function redactSensitive(value) {
  let text = String(value ?? '');
  for (const pattern of PATTERNS) text = text.replace(pattern, '[redigido]');
  return text;
}
