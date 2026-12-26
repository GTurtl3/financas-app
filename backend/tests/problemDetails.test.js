// Imports
import test from 'node:test';
import assert from 'node:assert/strict';
import { toProblemDetails, problemDetails } from '../src/middleware/problemDetails.js';

// RFC 9457
test('toProblemDetails mantém error e acrescenta campos RFC 9457', () => {
  const req = { originalUrl: '/api/v1/x', requestId: 'abc' };
  const p = toProblemDetails(404, { error: 'Endpoint não encontrado.' }, req);
  assert.equal(p.type, 'about:blank');
  assert.equal(p.title, 'Não encontrado');
  assert.equal(p.status, 404);
  assert.equal(p.detail, 'Endpoint não encontrado.');
  assert.equal(p.error, 'Endpoint não encontrado.');
  assert.equal(p.instance, '/api/v1/x');
  assert.equal(p.traceId, 'abc');
});

test('middleware só transforma erros da API', () => {
  const mw = problemDetails();
  const headers = {};
  let sent = null;
  const res = {
    statusCode: 400,
    setHeader: (k, v) => { headers[k] = v; },
    json: (b) => { sent = b; }
  };
  mw({ path: '/api/v1/x', originalUrl: '/api/v1/x' }, res, () => {});
  res.json({ error: 'Mau pedido.' });
  assert.equal(headers['Content-Type'], 'application/problem+json');
  assert.equal(sent.status, 400);

  const res2 = { statusCode: 200, setHeader: () => {}, json: (b) => { sent = b; } };
  mw({ path: '/api/v1/x' }, res2, () => {});
  res2.json({ ok: true });
  assert.deepEqual(sent, { ok: true });
});
