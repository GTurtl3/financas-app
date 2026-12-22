// Main Logic
export function createHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function requireNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw createHttpError(400, `O campo "${fieldName}" é obrigatório.`);
  }
  if (value.trim().length > 2000) {
    throw createHttpError(400, `O campo "${fieldName}" é demasiado longo.`);
  }
  return value.trim();
}

export function requireInteger(value, fieldName) {
  if (!Number.isSafeInteger(value) || Math.abs(value) > 900000000000000) {
    throw createHttpError(400, `O campo "${fieldName}" deve ser um número inteiro (cêntimos).`);
  }
  return value;
}

export function requirePositiveInteger(value, fieldName) {
  requireInteger(value, fieldName);
  if (value <= 0) {
    throw createHttpError(400, `O campo "${fieldName}" deve ser superior a zero.`);
  }
  return value;
}

export function requireValidDate(value, fieldName) {
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof value !== 'string' || !dateRegex.test(value)) {
    throw createHttpError(400, `O campo "${fieldName}" deve estar no formato YYYY-MM-DD.`);
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
    throw createHttpError(400, `O campo "${fieldName}" não é uma data real.`);
  }
  return value;
}

export function requireEnum(value, allowedValues, fieldName) {
  if (!allowedValues.includes(value)) {
    throw createHttpError(
      400,
      `Valor inválido para "${fieldName}". Permitidos: ${allowedValues.join(', ')}.`
    );
  }
  return value;
}

export function isSqliteUniqueError(error) {
  return error?.code === 'SQLITE_CONSTRAINT_UNIQUE';
}

// --- Validação de tipos (input malformado é 400, nunca 500) ---
export function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function requirePlainObject(value, fieldName = 'body') {
  if (value === undefined) return {};
  if (!isPlainObject(value)) {
    throw createHttpError(400, `O campo "${fieldName}" deve ser um objeto.`);
  }
  return value;
}

export function optionalString(value, fieldName, { maxLength = 2000 } = {}) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') {
    throw createHttpError(400, `O campo "${fieldName}" deve ser texto.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw createHttpError(400, `O campo "${fieldName}" é demasiado longo.`);
  }
  return trimmed || null;
}

export function optionalId(value, fieldName) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'object' || typeof value === 'boolean') {
    throw createHttpError(400, `O campo "${fieldName}" deve ser um número inteiro positivo.`);
  }
  return requirePositiveInteger(Number(value), fieldName);
}

export function requireIdArray(value, fieldName, { maxItems = 10000 } = {}) {
  if (!Array.isArray(value)) {
    throw createHttpError(400, `O campo "${fieldName}" deve ser uma lista de IDs.`);
  }
  if (value.length > maxItems) {
    throw createHttpError(400, `O campo "${fieldName}" tem demasiados itens (máx. ${maxItems}).`);
  }
  return value.map((id) => optionalId(id, fieldName)).filter((id) => id !== null);
}

export function requireIntegerInRange(value, fieldName, min, max) {
  requireInteger(value, fieldName);
  if (value < min || value > max) {
    throw createHttpError(400, `O campo "${fieldName}" deve estar entre ${min} e ${max}.`);
  }
  return value;
}

export function requireHexColor(value, fieldName = 'color') {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value.trim())) {
    throw createHttpError(400, `O campo "${fieldName}" deve ser uma cor hex (#RRGGBB).`);
  }
  return value.trim().toUpperCase();
}

export function requireIconName(value, fieldName = 'icon') {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(value.trim())) {
    throw createHttpError(400, `O campo "${fieldName}" deve ser um nome de ícone válido (minúsculas, dígitos e hífens).`);
  }
  return value.trim();
}
