// Motor de importação universal: qualquer banco/formato, deteção automática
// com confiança + pré-visualização. Sem chamadas externas; PDF é assistido
// (nunca automático cego) — ver README.
import path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import XLSX from '@e965/xlsx';
import { createHttpError } from './validation.js';
import { normalizeHeader, normalizeText } from './numberAndDate.js';
import { validateFileMagic, validateMovements } from './importSecurity.js';

export const SUPPORTED_EXTENSIONS = ['.csv', '.tsv', '.txt', '.xls', '.xlsx', '.ofx', '.qfx', '.qif', '.mt940', '.sta', '.pdf'];

export const BUILTIN_PROFILES = [
  { id: 'builtin-santander', name: 'Santander (incluído)', builtin: true, format: 'delimited',
    mapping: { dateHeader: 'data operacao', descriptionHeader: 'descricao', amountHeader: 'montante', balanceHeader: 'saldo', dateFormat: 'DMY', decimalSeparator: ',' } },
  { id: 'builtin-revolut', name: 'Revolut (incluído)', builtin: true, format: 'delimited',
    mapping: { dateHeader: 'completed date', descriptionHeader: 'description', amountHeader: 'amount', balanceHeader: 'balance', dateFormat: 'YMD', decimalSeparator: '.' } }
];

const HEADER_HINTS = {
  date: ['data', 'date', 'fecha', 'datum', 'posted', 'value date', 'data valor', 'data operacao', 'data movimento', 'completed date', 'started date'],
  description: ['descricao', 'description', 'descritivo', 'memo', 'name', 'payee', 'detalhe', 'details', 'conceito', 'concepto', 'libelle', 'buchungstext', 'historico'],
  amount: ['montante', 'amount', 'valor', 'importe', 'betrag', 'value', 'quantia', 'movimento'],
  balance: ['saldo', 'balance', 'solde', 'kontostand'],
  debit: ['debito', 'debit', 'saida', 'withdrawal', 'cargo', 'soll'],
  credit: ['credito', 'credit', 'entrada', 'deposit', 'abono', 'haben'],
  currency: ['currency', 'moeda', 'devise', 'wahrung']
};

export function decodeText(buffer) {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buffer), encoding: 'utf-16le' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buffer), encoding: 'utf-16be' };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buffer), encoding: 'windows-1252' };
  }
}

export function detectFormat(buffer, originalName = '') {
  const ext = path.extname(originalName).toLowerCase();
  const head = buffer.subarray(0, 4096).toString('latin1');
  if (head.slice(0, 1024).includes('%PDF')) return 'pdf';
  if (/OFXHEADER|<OFX>/i.test(head) || ext === '.ofx' || ext === '.qfx') return 'ofx';
  if (/^!Type:/im.test(head) || ext === '.qif') return 'qif';
  if (/^:20:/m.test(head) && /^:61:/m.test(head) || ext === '.mt940' || ext === '.sta') return 'mt940';
  if (ext === '.xlsx' || ext === '.xls') return 'excel';
  if (ext === '.tsv') return 'tsv';
  return 'delimited';
}

function pad2(n) { return String(n).padStart(2, '0'); }

export function parseDateWithFormat(raw, dateFormat = 'DMY') {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    const p = XLSX.SSF.parse_date_code(raw);
    return p ? `${p.y}-${pad2(p.m)}-${pad2(p.d)}` : null;
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getUTCFullYear()}-${pad2(raw.getUTCMonth() + 1)}-${pad2(raw.getUTCDate())}`;
  }
  const text = normalizeText(raw);
  let m = text.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) {
    const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (y < 1900 || y > 2100 || check.getUTCFullYear() !== y
      || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  m = text.match(/^(\d{1,4})[-/. ](\d{1,2})[-/. ](\d{1,4})/);
  if (!m) return null;
  let [, a, b, c] = m;
  let y; let mo; let d;
  if (a.length === 4) { y = a; mo = b; d = c; }
  else {
    y = c.length === 2 ? `20${c}` : c;
    if (dateFormat === 'MDY') { mo = a; d = b; } else { d = a; mo = b; }
  }
  d = Number(d); mo = Number(mo); y = Number(y);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

export function parseAmountUniversal(raw, decimalSeparator = null) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) : null;
  let text = normalizeText(raw).replace(/(eur|usd|gbp|chf|€|\$|£)/gi, '').replace(/\s+/g, '');
  let sign = 1;
  if (/^\(.*\)$/.test(text)) { sign = -1; text = text.slice(1, -1); }
  if (text.endsWith('-')) { sign = -1; text = text.slice(0, -1); }
  if (/DR$/i.test(text)) { sign = -1; text = text.replace(/DR$/i, ''); }
  if (/CR$/i.test(text)) { text = text.replace(/CR$/i, ''); }
  if (text.startsWith('+')) text = text.slice(1);
  if (text.startsWith('-')) { sign = -1; text = text.slice(1); }
  if (!decimalSeparator && /^\d{1,3}([.,]\d{3})+$/.test(text)) {
    return sign * Number(text.replace(/[.,]/g, '')) * 100;
  }
  const dec = decimalSeparator || (text.lastIndexOf(',') > text.lastIndexOf('.') ? ',' : '.');
  const thousands = dec === ',' ? '.' : ',';
  text = text.split(thousands).join('').replace(dec, '.');
  const value = Number(text);
  return Number.isFinite(value) ? sign * Math.round(value * 100) : null;
}

function scoreHeaderCell(cell, hints) {
  const norm = normalizeHeader(cell);
  if (!norm) return 0;
  let best = 0;
  for (const hint of hints) {
    if (norm === hint) best = Math.max(best, 3);
    else if (norm.includes(hint)) best = Math.max(best, 2);
  }
  return best;
}

export function detectMapping(rows) {
  let best = null;
  const scanLimit = Math.min(rows.length, 25);
  for (let r = 0; r < scanLimit; r += 1) {
    const row = rows[r] || [];
    const mapping = {};
    const scores = {};
    for (const [field, hints] of Object.entries(HEADER_HINTS)) {
      let bestIdx = -1; let bestScore = 0;
      row.forEach((cell, idx) => {
        const s = scoreHeaderCell(cell, hints);
        if (s > bestScore) { bestScore = s; bestIdx = idx; }
      });
      if (bestIdx >= 0) { mapping[field] = bestIdx; scores[field] = bestScore; }
    }
    // amount não pode ser a coluna de saldo/débito/crédito
    if (mapping.amount !== undefined && [mapping.balance, mapping.debit, mapping.credit].includes(mapping.amount)) {
      delete mapping.amount; scores.amount = 0;
    }
    const hasCore = mapping.date !== undefined && mapping.description !== undefined &&
      (mapping.amount !== undefined || mapping.debit !== undefined || mapping.credit !== undefined);
    const score = Object.values(scores).reduce((a, b) => a + b, 0) + (hasCore ? 6 : 0);
    if (!best || score > best.score) best = { headerRow: r, mapping, scores, score, hasCore };
  }
  return best;
}

function inferDateFormat(rows, headerRow, dateIdx) {
  let dmy = 0; let mdy = 0; let ymd = 0;
  for (let i = headerRow + 1; i < Math.min(rows.length, headerRow + 40); i += 1) {
    const text = normalizeText(rows[i]?.[dateIdx]);
    const m = text.match(/^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})/);
    if (!m) continue;
    if (m[1].length === 4) ymd += 1;
    else if (Number(m[1]) > 12) dmy += 1;
    else if (Number(m[2]) > 12) mdy += 1;
  }
  if (ymd > 0 && ymd >= dmy && ymd >= mdy) return 'YMD';
  return mdy > dmy ? 'MDY' : 'DMY';
}

function inferDecimalSeparator(rows, headerRow, idx) {
  if (idx === undefined) return null;
  let comma = 0; let dot = 0;
  for (let i = headerRow + 1; i < Math.min(rows.length, headerRow + 40); i += 1) {
    const text = normalizeText(rows[i]?.[idx]);
    if (/,\d{1,2}$/.test(text)) comma += 1;
    if (/\.\d{1,2}$/.test(text)) dot += 1;
  }
  if (comma === 0 && dot === 0) return null;
  return comma >= dot ? ',' : '.';
}

function resolveMapping(rows, mapping = {}) {
  const detected = detectMapping(rows);
  const headerRow = mapping.headerRow ?? detected.headerRow;
  const headers = (rows[headerRow] || []).map((h) => normalizeHeader(h));
  const byHeader = (name) => (name ? headers.findIndex((h) => h === normalizeHeader(name) || h.includes(normalizeHeader(name))) : -1);
  const pick = (field) => {
    const fromHeader = byHeader(mapping[`${field}Header`]);
    if (fromHeader >= 0) return fromHeader;
    if (Number.isInteger(mapping[field])) return mapping[field];
    return detected.mapping[field];
  };
  const resolved = {
    headerRow,
    date: pick('date'), description: pick('description'), amount: pick('amount'),
    balance: pick('balance'), debit: pick('debit'), credit: pick('credit'),
    currency: pick('currency'),
    invertSign: Boolean(mapping.invertSign)
  };
  resolved.dateFormat = mapping.dateFormat || inferDateFormat(rows, headerRow, resolved.date);
  resolved.decimalSeparator = mapping.decimalSeparator ||
    inferDecimalSeparator(rows, headerRow, resolved.amount ?? resolved.debit ?? resolved.credit);
  return { resolved, detected };
}

export function parseRowsUniversal(rows, mapping = {}) {
  const { resolved, detected } = resolveMapping(rows, mapping);
  const movements = [];
  let ignoredCount = 0;
  for (let i = resolved.headerRow + 1; i < rows.length; i += 1) {
    const row = rows[i] || [];
    if (!row.some((c) => normalizeText(c) !== '')) continue;
    const date = parseDateWithFormat(row[resolved.date], resolved.dateFormat);
    const description = normalizeText(row[resolved.description]);
    let amount = null;
    if (resolved.amount !== undefined && resolved.amount >= 0) {
      amount = parseAmountUniversal(row[resolved.amount], resolved.decimalSeparator);
    }
    if (amount === null && (resolved.debit !== undefined || resolved.credit !== undefined)) {
      const debit = Math.abs(parseAmountUniversal(row[resolved.debit], resolved.decimalSeparator) || 0);
      const credit = Math.abs(parseAmountUniversal(row[resolved.credit], resolved.decimalSeparator) || 0);
      if (debit || credit) amount = credit - debit;
    }
    if (amount !== null && resolved.invertSign) amount = -amount;
    if (!date || !description || amount === null || amount === 0) { ignoredCount += 1; continue; }
    const rawCurrency = resolved.currency !== undefined && resolved.currency >= 0
      ? normalizeText(row[resolved.currency]).toUpperCase() : '';
    movements.push({
      date, description, amount,
      currency: /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : null,
      balance: resolved.balance !== undefined && resolved.balance >= 0
        ? parseAmountUniversal(row[resolved.balance], resolved.decimalSeparator) : null,
      timestamp: '',
      raw: Object.fromEntries(row.map((v, idx) => [`col_${idx}`, v]))
    });
  }
  const coreFields = ['date', 'description', 'amount'].filter((f) => resolved[f] !== undefined && resolved[f] >= 0).length;
  const parsedRatio = movements.length + ignoredCount > 0 ? movements.length / (movements.length + ignoredCount) : 0;
  const confidence = Math.round(Math.min(1,
    (detected.hasCore ? 0.45 : 0.15) + coreFields * 0.1 + parsedRatio * 0.25 +
    (resolved.balance !== undefined && resolved.balance >= 0 ? 0.05 : 0)) * 100) / 100;
  return {
    movements, ignoredCount, mapping: resolved, confidence,
    headers: (rows[resolved.headerRow] || []).map((h) => normalizeText(h)),
    headerRow: resolved.headerRow
  };
}

function detectDelimiter(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = ','; let bestScore = -1;
  for (const delim of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => l.split(delim).length - 1);
    const consistent = counts.filter((c) => c > 0).length;
    const score = consistent * 10 + Math.min(...counts.map((c) => Math.min(c, 8)));
    if (score > bestScore) { bestScore = score; best = delim; }
  }
  return best;
}

function parseOfx(text) {
  const movements = [];
  const blocks = text.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) || [];
  const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}>([^<\\r\\n]+)`, 'i'));
    return m ? m[1].trim() : '';
  };
  for (const block of blocks) {
    const date = parseDateWithFormat(tag(block, 'DTPOSTED').slice(0, 8), 'YMD');
    const amount = parseAmountUniversal(tag(block, 'TRNAMT'), '.');
    const description = normalizeText([tag(block, 'NAME'), tag(block, 'MEMO')].filter(Boolean).join(' — ')) || 'Movimento OFX';
    if (!date || amount === null || amount === 0) continue;
    movements.push({ date, description, amount, balance: null, timestamp: tag(block, 'FITID'), raw: { fitid: tag(block, 'FITID') } });
  }
  const bal = text.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i);
  return { movements, ignoredCount: blocks.length - movements.length,
    statementBalance: bal ? parseAmountUniversal(bal[1], '.') : null };
}

function parseQif(text) {
  const movements = [];
  let current = {};
  const flush = () => {
    if (current.date && current.amount !== null && current.amount !== 0) {
      movements.push({ date: current.date, description: current.description || 'Movimento QIF',
        amount: current.amount, balance: null, timestamp: '', raw: {} });
    }
    current = {};
  };
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const code = line[0]; const value = line.slice(1).trim();
    if (code === 'D') current.date = parseDateWithFormat(value.replace(/'/g, '/'), 'MDY') || parseDateWithFormat(value.replace(/'/g, '/'), 'DMY');
    else if (code === 'T' || code === 'U') current.amount = parseAmountUniversal(value, '.');
    else if (code === 'P') current.description = normalizeText(value);
    else if (code === 'M' && !current.description) current.description = normalizeText(value);
    else if (code === '^') flush();
  }
  flush();
  return { movements, ignoredCount: 0, statementBalance: null };
}

function parseMt940(text) {
  const movements = [];
  const lines = text.split(/\r?\n/);
  let current = null;
  const flush = () => { if (current) movements.push(current); current = null; };
  for (const line of lines) {
    const m61 = line.match(/^:61:(\d{2})(\d{2})(\d{2})(?:\d{4})?(C|D|RC|RD)([\d,]+)/);
    if (m61) {
      flush();
      const amountAbs = parseAmountUniversal(m61[5], ',') || 0;
      // C crédito (+), D débito (-); RC/RD são estornos: RC anula um crédito
      // (sai, -) e RD anula um débito (entra, +).
      const sign = (m61[4] === 'D' || m61[4] === 'RC') ? -1 : 1;
      const mtDate = parseDateWithFormat(`20${m61[1]}${m61[2]}${m61[3]}`, 'YMD');
      if (!mtDate) continue;
      current = {
        date: mtDate,
        description: 'Movimento MT940',
        amount: sign * Math.abs(amountAbs),
        balance: null, timestamp: '', raw: { line61: line }
      };
      continue;
    }
    if (current && line.startsWith(':86:')) {
      const desc = normalizeText(line.slice(4).replace(/~\d+/g, ' '));
      if (desc) current.description = desc;
    } else if (current && !line.startsWith(':') && current.description !== 'Movimento MT940') {
      current.description = normalizeText(`${current.description} ${line}`);
    }
  }
  flush();
  const bal = text.match(/:62F:(C|D)\d{6}[A-Z]{3}([\d,]+)/);
  return { movements: movements.filter((m) => m.amount !== 0), ignoredCount: 0,
    statementBalance: bal ? (bal[1] === 'D' ? -1 : 1) * Math.abs(parseAmountUniversal(bal[2], ',') || 0) : null };
}

function analyzeStatementInner(buffer, originalName = '', mapping = {}) {
  validateFileMagic(buffer, originalName);
  const format = detectFormat(buffer, originalName);
  if (format === 'pdf') {
    return { format, encoding: null, delimiter: null, headers: [], headerRow: null, mapping: {},
      confidence: 0, movements: [], ignoredCount: 0, statementBalance: null, assisted: true,
      warning: 'PDF: só extratos Santander são lidos automaticamente. Exporta CSV/OFX do banco ou introduz os movimentos manualmente.' };
  }
  if (format === 'excel') {
    const workbook = XLSX.read(buffer, { type: 'buffer', raw: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw createHttpError(400, 'O ficheiro Excel não contém folhas de cálculo.');
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    const parsed = parseRowsUniversal(rows, mapping);
    return { format, encoding: null, delimiter: null, statementBalance: null, ...parsed };
  }
  const { text, encoding } = decodeText(buffer);
  if (format === 'ofx' || format === 'qif' || format === 'mt940') {
    const parsed = format === 'ofx' ? parseOfx(text) : format === 'qif' ? parseQif(text) : parseMt940(text);
    return { format, encoding, delimiter: null, headers: [], headerRow: null, mapping: {},
      confidence: parsed.movements.length > 0 ? 0.95 : 0, ...parsed };
  }
  const delimiter = format === 'tsv' ? '\t' : detectDelimiter(text);
  const rows = parseCsv(text, { delimiter, relax_column_count: true, skip_empty_lines: false, bom: true });
  const parsed = parseRowsUniversal(rows, mapping);
  return { format: delimiter === '\t' ? 'tsv' : 'delimited', encoding, delimiter, statementBalance: null, ...parsed };
}

export function previewFromAnalysis(analysis) {
  const { movements, ...rest } = analysis;
  return { ...rest, totalMovements: movements.length, preview: movements.slice(0, 10) };
}

export function analyzeStatement(buffer, originalName = '', mapping = {}) {
  const analysis = analyzeStatementInner(buffer, originalName, mapping);
  validateMovements(analysis.movements);
  if (!analysis.detectedAccount) {
    const headers = (analysis.headers || []).join(' ').toLowerCase();
    if (headers.includes('data opera') || /santander/i.test(originalName)) {
      analysis.detectedAccount = { bank: 'Santander', parser_type: 'SANTANDER', currency: 'EUR', suggested_name: 'Santander' };
    } else if (headers.includes('completed date') || /revolut/i.test(originalName)) {
      analysis.detectedAccount = { bank: 'Revolut', parser_type: 'REVOLUT', currency: 'EUR', suggested_name: 'Revolut' };
    }
  }
  return analysis;
}

// Via assíncrona (worker): PDF Santander é analisado a sério; outros PDFs
// continuam assistidos. Deteção de conta também para perfis incluídos.
export async function analyzeStatementAsync(buffer, originalName = '', mapping = {}) {
  validateFileMagic(buffer, originalName);
  if (detectFormat(buffer, originalName) === 'pdf') {
    const { analyzeSantanderPdf } = await import('./santanderPdf.js');
    const analysis = await analyzeSantanderPdf(buffer);
    validateMovements(analysis.movements);
    return analysis;
  }
  const analysis = analyzeStatement(buffer, originalName, mapping);
  const headers = (analysis.headers || []).join(' ').toLowerCase();
  if (headers.includes('data operacao') || /santander/i.test(originalName)) {
    analysis.detectedAccount = { bank: 'Santander', parser_type: 'SANTANDER', currency: 'EUR', suggested_name: 'Santander' };
  } else if (headers.includes('completed date') || /revolut/i.test(originalName)) {
    analysis.detectedAccount = { bank: 'Revolut', parser_type: 'REVOLUT', currency: 'EUR', suggested_name: 'Revolut' };
  }
  return analysis;
}
