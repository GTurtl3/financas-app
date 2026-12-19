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