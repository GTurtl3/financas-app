// Imports
import path from 'node:path';
import XLSX from '@e965/xlsx';
import { parse as parseCsv } from 'csv-parse/sync';
import { createHttpError } from './validation.js';
import { validateFileMagic } from './importSecurity.js';

// Helper Methods
function detectCsvDelimiter(csvText) {
  const firstLines = csvText.split(/\r?\n/).slice(0, 15).join('\n');
  const semicolons = (firstLines.match(/;/g) || []).length;
  const commas = (firstLines.match(/,/g) || []).length;
  return semicolons > commas ? ';' : ',';
}

function readCsvBuffer(buffer) {
  const text = buffer.toString('utf-8').replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(text);

  return parseCsv(text, {
    delimiter,
    relax_column_count: true,
    skip_empty_lines: false
  });
}

function readExcelBuffer(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw createHttpError(400, 'O ficheiro Excel não contém folhas de cálculo.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
}

// Main Logic
export function readRowsFromBuffer(buffer, originalFilename) {
  validateFileMagic(buffer, originalFilename);
  const ext = path.extname(originalFilename || '').toLowerCase();

  if (ext === '.csv') {
    return readCsvBuffer(buffer);
  }
  if (ext === '.xlsx' || ext === '.xls') {
    return readExcelBuffer(buffer);
  }

  throw createHttpError(400, 'Formato não suportado. Envia um ficheiro .csv, .xlsx ou .xls.');
}