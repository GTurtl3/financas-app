// PR5: API-first /api/v1 (UI sem pedidos sem versão, alias /api mantém-se),
// OpenAPI 3.1 modular com cobertura total das rotas montadas e âmbitos
// coerentes, statsService modular com agregações SQL do overview sem mudar
// métricas (reconciliação contra valores calculados à mão).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rootDir = path.resolve(backendDir, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fin-pr5-'));
process.env.DB_PATH = path.join(tmpDir, 'financas.sqlite');
const { initDatabase } = await import('../src/db/database.js');
const { createApp } = await import('../src/app.js');
const { buildOpenApiSpec, OPENAPI_ROUTES, requiredScope } = await import('../src/docs/openapi.js');
const { authorizeApiAccess } = await import('../src/auth/apiTokens.js');
const { modules } = await import('../src/modules/registry.js');
const stats = await import('../src/services/statsService.js');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

test('frontend: zero pedidos sem /v1 (runtimeConfig é a única porta)', () => {
  const files = walk(path.join(rootDir, 'frontend/src'))
    .filter((f) => /\.(js|vue)$/.test(f));
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf-8');
    // Nenhum literal /api/ sem v1 a seguir (o texto de ajuda já usa /api/v1).
    assert.doesNotMatch(text, /\/api\/(?!v1\b)/, path.relative(rootDir, file));
    // fetch direto só no apiClient/reauth, sempre via apiUrl().
    if (!file.endsWith('apiClient.js') && !file.endsWith('reauthService.js')) {
      assert.doesNotMatch(text, /\bfetch\(/, path.relative(rootDir, file));
    }
  }
  const runtime = fs.readFileSync(
    path.join(rootDir, 'frontend/src/services/runtimeConfig.js'), 'utf-8');
  assert.match(runtime, /`\/v1\$\{clean\}`/);
  assert.match(runtime, /\/api\$\{versioned\}/);
});

test('openapi: válido, cobertura total das rotas montadas, âmbitos coerentes', () => {
  const spec = buildOpenApiSpec();
  assert.equal(spec.openapi, '3.1.0');
  assert.equal(spec.servers[0].url, '/api/v1');
  assert.match(spec.servers[1].description, /retrocompatível/);
  for (const scheme of ['bearerAuth', 'cookieAuth', 'sessionToken']) {
    assert.ok(spec.components.securitySchemes[scheme], scheme);
  }
  assert.ok(spec.components.schemas.Error);
  assert.match(JSON.stringify(spec), /admin nunca para agentes/);

  // Rotas montadas reais: registry (mount -> router) + auth/vault/security,
  // lidas dos ficheiros de rotas; mais /modules e /openapi.json de app.js.
  const routerFile = {
    accountRoutes: 'accountRoutes', categoryRoutes: 'categoryRoutes', ruleRoutes: 'ruleRoutes',
    transactionRoutes: 'transactionRoutes', importRoutes: 'importRoutes', personRoutes: 'personRoutes',
    debtRoutes: 'debtRoutes', statsRoutes: 'statsRoutes', insightsRoutes: 'insightsRoutes',
    automationRoutes: 'automationRoutes', tagRoutes: 'tagRoutes', planningRoutes: 'planningRoutes',
    budgetRoutes: 'budgetRoutes', netWorthRoutes: 'netWorthRoutes', goalRoutes: 'goalRoutes',
    investmentRoutes: 'investmentRoutes', loanRoutes: 'loanRoutes', reportRoutes: 'reportRoutes',
    healthRoutes: 'healthRoutes', backupRoutes: 'backupRoutes', auditRoutes: 'auditRoutes'
  };
  const mounted = new Set(['get /modules', 'get /openapi.json']);
  const addRouter = (mount, file) => {
    const text = fs.readFileSync(path.join(backendDir, 'src/routes', `${file}.js`), 'utf-8');
    for (const match of text.matchAll(/router\.(get|post|put|patch|delete)\('([^']+)'/g)) {
      const sub = match[2] === '/' ? '' : match[2].replace(/:(\w+)/g, '{$1}');
      mounted.add(`${match[1]} ${mount}${sub}`);
    }
  };
  for (const mod of modules) {
    for (const route of mod.routes) addRouter(route.mount, routerFile[route.router]);
  }
  addRouter('/auth', 'authRoutes');
  addRouter('/vault', 'vaultRoutes');
  addRouter('/security', 'securityRoutes');

  assert.deepEqual([...OPENAPI_ROUTES].sort(), [...mounted].sort());
  assert.equal(new Set(OPENAPI_ROUTES).size, OPENAPI_ROUTES.length);

  // Cada operação: resumo, tag, segurança, respostas de erro, âmbito.
  let ops = 0;
  for (const [routePath, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      ops += 1;
      assert.ok(op.summary, `${method} ${routePath}`);
      assert.ok(op.tags?.length, `${method} ${routePath}`);
      assert.ok(op.security?.length, `${method} ${routePath}`);
      for (const code of ['400', '401', '403', '429']) {
        assert.ok(op.responses[code], `${method} ${routePath} ${code}`);
      }
      const scope = op['x-min-scope'];
      assert.equal(scope, requiredScope(method, routePath));
      // Coerência com a autorização real dos tokens (apiTokens.js).
      const reqPath = `/v1${routePath.replace(/\{\w+\}/g, '1')}`;
      const upper = method.toUpperCase();
      if (scope === 'read') {
        assert.equal(authorizeApiAccess({ scope: 'read' }, upper, reqPath), true, reqPath);
      } else if (scope === 'write') {
        assert.equal(authorizeApiAccess({ scope: 'read' }, upper, reqPath), false, reqPath);
        assert.equal(authorizeApiAccess({ scope: 'write' }, upper, reqPath), true, reqPath);
      } else if (scope === 'admin') {
        assert.equal(authorizeApiAccess({ scope: 'write' }, upper, reqPath), false, reqPath);
        assert.equal(authorizeApiAccess({ scope: 'admin' }, upper, reqPath), true, reqPath);
      } else { // session: token write nunca chega (step-up/áreas sensíveis)
        assert.equal(authorizeApiAccess({ scope: 'read' }, upper, reqPath), false, reqPath);
        assert.deepEqual(op.security, [{ cookieAuth: [] }, { sessionToken: [] }], reqPath);
      }
    }
  }
  assert.equal(ops, mounted.size);
});

test('stats SQL: métricas reconciliadas à mão (REAL_COST e CASH_FLOW)', () => {
  const db = initDatabase();
  const acc = (name, currency = 'EUR') => Number(db.prepare(
    "INSERT INTO accounts (name, type, currency, initial_balance) VALUES (?, 'BANK', ?, 0)"
  ).run(name, currency).lastInsertRowid);
  const a1 = acc('Principal'); const a2 = acc('Poupança'); const a3 = acc('Dólares', 'usd');
  const cat = (name, type) => {
    db.prepare('INSERT OR IGNORE INTO categories (name, type) VALUES (?, ?)').run(name, type);
    return db.prepare('SELECT id FROM categories WHERE name = ?').get(name).id;
  };
  const cExp = cat('Supermercado', 'EXPENSE'); const cInc = cat('Salário', 'INCOME');
  const person = Number(db.prepare("INSERT INTO people (name, type) VALUES ('Ana', 'PERSON')").run().lastInsertRowid);
  const tag = Number(db.prepare("INSERT INTO tags (name, color) VALUES ('essencial', '#111111')").run().lastInsertRowid);
  const ins = db.prepare(`INSERT INTO transactions
    (account_id, category_id, person_id, date, amount, description, type, linked_transaction_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const compra = Number(ins.run(a1, cExp, person, '2026-06-05', -10000, 'COMPRA', 'EXPENSE', null).lastInsertRowid);
  db.prepare('INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)').run(compra, tag);
  db.prepare(`INSERT INTO debts (person_id, transaction_id, amount, direction, description, date)
    VALUES (?, ?, 3000, 'OWED_TO_ME', 'parte da Ana', '2026-06-05')`).run(person, compra);
  ins.run(a1, cInc, null, '2026-06-01', 100000, 'SALARIO', 'INCOME', null);
  ins.run(a1, null, null, '2026-06-07', 2000, 'REEMBOLSO', 'REFUND', compra);
  ins.run(a1, null, person, '2026-06-08', 5000, 'ACERTO', 'DEBT_SETTLEMENT', null);
  ins.run(a1, null, null, '2026-06-10', -25000, 'TRF REVOLUT TOP-UP', 'EXPENSE', null);
  ins.run(a2, null, null, '2026-06-11', 25000, 'TRF REVOLUT RECEBIDA', 'INCOME', null);
  ins.run(a1, null, null, '2026-06-12', 77700, 'TRF SALARIO EMPRESA', 'INCOME', null);
  ins.run(a3, cExp, null, '2026-06-05', -4000, 'COMPRA USD', 'EXPENSE', null);

  const real = stats.getStatsOverview({});
  // EUR REAL_COST: receita 100000+77700; despesa (10000-3000 owed)-2000 refund.
  assert.equal(real.totals.income, 177700);
  assert.equal(real.totals.expense, 5000);
  assert.equal(real.totals.net, 172700);
  assert.equal(real.totals.totals_by_currency.USD.expense, 4000);
  assert.equal(real.totals.internal_transfers_excluded.pairs, 1);
  assert.equal(real.totals.internal_transfers_excluded.trf_unpaired.count, 1);
  const superCat = real.by_category.find((c) => c.category_name === 'Supermercado');
  assert.equal(superCat.total_amount, 5000); // 7000 real - 2000 refund herdado
  assert.equal(superCat.transaction_count, 2);
  assert.equal(real.by_tag[0].total_spent, 7000);
  assert.equal(real.by_profile[0].total_spent, 7000);
  assert.equal(real.monthly_evolution.at(-1).month, '2026-06');
  assert.equal(real.audit.reconciliation.balance_check, 0);

  const cash = stats.getStatsOverview({ mode: 'CASH_FLOW' });
  // CASH_FLOW EUR: entradas 100000+2000+5000+77700; saídas 10000 (par excluído).
  assert.equal(cash.totals.income, 184700);
  assert.equal(cash.totals.expense, 10000);
  const acertos = cash.by_category.find((c) => c.category_name === 'Acertos de Dívida');
  assert.equal(acertos, undefined); // acerto positivo entra como receita
  assert.ok(cash.income_by_category.some((c) => c.category_name === 'Acertos de Dívida'));

  // Filtro por conta parametrizado (sem interpolação) e datas.
  const filtered = stats.getStatsOverview({ accountIds: String(a3) });
  assert.equal(filtered.totals.income, 0); // headline EUR sem movimentos EUR
  assert.equal(filtered.totals.totals_by_currency.USD.expense, 4000);
});

test('alias /api e contrato /api/v1 servem o mesmo; read só em v1', async (t) => {
  process.env.AUTH_DISABLED = '1';
  t.after(() => { delete process.env.AUTH_DISABLED; });
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const [v1, alias] = await Promise.all([
    fetch(`${base}/api/v1/openapi.json`).then((r) => r.json()),
    fetch(`${base}/api/openapi.json`).then((r) => r.json())
  ]);
  assert.deepEqual(alias, v1);
  assert.equal((await fetch(`${base}/api/v1/stats/dashboard`)).status, 200);
  assert.equal((await fetch(`${base}/api/stats/dashboard`)).status, 200);
  assert.equal((await fetch(`${base}/api/v1/modules`)).status, 200);
  const modulesBody = await (await fetch(`${base}/api/v1/modules`)).json();
  assert.equal(modulesBody.apiVersion, 'v1');
});
