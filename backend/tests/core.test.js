// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseAmountToCents, parseFlexibleDate, buildExternalHash } from '../src/utils/numberAndDate.js';
import { parseSantanderRows } from '../src/utils/parsers/santanderParser.js';
import { parseRevolutRows } from '../src/utils/parsers/revolutParser.js';
import { encryptBackupBuffer, decryptBackupBuffer } from '../src/utils/backupCrypto.js';
import {
  assertSafeBindConfiguration,
  createLocalAccessGuard,
  isAllowedOrigin,
  isLoopbackHostname
} from '../src/middleware/localAccessGuard.js';
import { resolveDatabasePath } from '../src/db/database.js';

// Dinheiro e datas
test('parseAmountToCents trata formatos PT e EN sem float drift', () => {
  assert.equal(parseAmountToCents('1.234,56'), 123456);
  assert.equal(parseAmountToCents('-12,30'), -1230);
  assert.equal(parseAmountToCents('12.30'), 1230);
  assert.equal(parseAmountToCents(0.1 + 0.2), 30);
  assert.equal(parseAmountToCents(''), null);
  assert.equal(parseAmountToCents('abc'), null);
});

test('parseFlexibleDate aceita DD/MM/YYYY e YYYY-MM-DD', () => {
  assert.equal(parseFlexibleDate('05/01/2026'), '2026-01-05');
  assert.equal(parseFlexibleDate('2026-01-05'), '2026-01-05');
  assert.equal(parseFlexibleDate('sem data'), null);
});

test('buildExternalHash é estável e distingue ocorrências', () => {
  const base = { accountId: 1, date: '2026-01-05', amount: -1230, description: 'Café' };
  assert.equal(buildExternalHash(base), buildExternalHash({ ...base }));
  assert.notEqual(
    buildExternalHash({ ...base, occurrenceIndex: 1 }),
    buildExternalHash({ ...base, occurrenceIndex: 2 })
  );
});

// Parsers (dados sintéticos, sem extratos reais)
test('parser Santander lê movimentos e ignora linhas inválidas', () => {
  const { movements, ignoredCount } = parseSantanderRows([
    ['Extrato sintético'],
    ['Data Operação', 'Descrição', 'Montante', 'Saldo'],
    ['05/01/2026', 'Supermercado Exemplo', '-12,30', '100,00'],
    ['06/01/2026', 'Salário Exemplo', '1.000,00', '1.100,00'],
    ['linha', 'invalida', '', '']
  ]);
  assert.equal(movements.length, 2);
  assert.equal(movements[0].amount, -1230);
  assert.equal(movements[1].amount, 100000);
  assert.equal(ignoredCount, 1);
});

test('parser Revolut ignora PENDING e marca topup como transferência', () => {
  const { movements, ignoredCount } = parseRevolutRows([
    ['Type', 'Started Date', 'Completed Date', 'Description', 'Amount', 'Fee', 'Currency', 'State', 'Balance'],
    ['CARD_PAYMENT', '2026-01-05 10:00:00', '2026-01-05 10:00:00', 'Café Exemplo', '-3.50', '0', 'EUR', 'COMPLETED', '50.00'],
    ['CARD_PAYMENT', '2026-01-06 10:00:00', '', 'Pendente Exemplo', '-9.99', '0', 'EUR', 'PENDING', ''],
    ['TOPUP', '2026-01-07 10:00:00', '2026-01-07 10:00:00', 'Topup Exemplo', '20.00', '0', 'EUR', 'COMPLETED', '70.00']
  ]);
  assert.equal(movements.length, 2);
  assert.equal(movements[0].amount, -350);
  assert.equal(movements[1].suggestedTypeOverride, 'TRANSFER');
  assert.equal(ignoredCount, 1);
});

// Guard de acesso local
test('guard só aceita loopback e a origem do frontend local', () => {
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('evil.example'), false);
  assert.equal(isAllowedOrigin('http://localhost:5173', 'http://localhost:5173'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173', 'http://localhost:5173'), true);
  assert.equal(isAllowedOrigin('https://evil.example', 'http://localhost:5173'), false);
  assert.equal(isAllowedOrigin(undefined, 'http://localhost:5173'), true);
});

test('guard rejeita Host externo e exige token quando configurado', () => {
  const guard = createLocalAccessGuard({
    configuredOrigin: 'http://localhost:5173',
    apiToken: 'token-local-de-teste-123'
  });
  const run = (headers) => {
    let status = 200;
    const res = {
      status(code) { status = code; return this; },
      json() { return this; }
    };
    let nextCalled = false;
    guard({ headers }, res, () => { nextCalled = true; });
    return { status, nextCalled };
  };

  assert.deepEqual(run({ host: 'evil.example' }), { status: 403, nextCalled: false });
  assert.deepEqual(run({ host: '127.0.0.1:3001' }), { status: 401, nextCalled: false });
  assert.deepEqual(
    run({ host: '127.0.0.1:3001', 'x-api-token': 'token-local-de-teste-123' }),
    { status: 200, nextCalled: true }
  );
  assert.deepEqual(
    run({ host: 'localhost:3001', origin: 'https://evil.example', 'x-api-token': 'token-local-de-teste-123' }),
    { status: 403, nextCalled: false }
  );
});

test('bind fora de loopback sem token é recusado', () => {
  assert.throws(() => assertSafeBindConfiguration('0.0.0.0', ''));
  assert.throws(() => assertSafeBindConfiguration('127.0.0.1', 'curto'));
  assert.doesNotThrow(() => assertSafeBindConfiguration('127.0.0.1', ''));
  assert.doesNotThrow(() => assertSafeBindConfiguration('0.0.0.0', 'token-local-de-teste-123'));
});

// Backup encriptado
test('backup encriptado faz roundtrip e rejeita passphrase errada', () => {
  const plain = Buffer.from('SQLite format 3\0dados-sinteticos');
  const encrypted = encryptBackupBuffer(plain, 'passphrase-de-teste');
  assert.equal(encrypted.includes('dados-sinteticos'), false);
  assert.deepEqual(decryptBackupBuffer(encrypted, 'passphrase-de-teste'), plain);
  assert.throws(() => decryptBackupBuffer(encrypted, 'passphrase-errada'));
  assert.throws(() => encryptBackupBuffer(plain, 'curta'));
});

// Caminho da BD independente do cwd
test('resolveDatabasePath é relativo à pasta backend, não ao cwd', () => {
  const resolved = resolveDatabasePath('../data/financas.sqlite');
  assert.equal(path.basename(path.dirname(resolved)), 'data');
  assert.equal(path.basename(resolved), 'financas.sqlite');
  assert.notEqual(path.dirname(resolved), process.cwd());
});
