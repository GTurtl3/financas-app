// Data "de hoje" no fuso horário LOCAL do utilizador (nunca UTC):
// toISOString() muda de dia perto da meia-noite conforme o fuso.
// Módulo puro (sem Vue) para ser testável a partir dos testes do backend.

// --- Main Logic ---
export function localDateISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function localTodayISO() {
  return localDateISO(new Date());
}

export function localYearMonth(date = new Date()) {
  return localDateISO(date).slice(0, 7);
}
