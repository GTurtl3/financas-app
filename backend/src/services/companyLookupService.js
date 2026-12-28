// Descoberta online OPT-IN só de empresas. Envia apenas nome
// normalizado (Wikidata, dados CC0) ou NIPC (VIES da Comissão
// Europeia, gratuito sem chave). Nunca pessoas, valores, datas ou
// contas. Sem consentimento explícito por consulta, nada sai.
// Preview primeiro; confirmar cria regra local. Cache só local.
import { getDatabase } from '../db/database.js';
import { createHttpError } from '../utils/validation.js';
import { matchPortugueseEntitySpec, resolveSemanticCategoryId } from './automationService.js';
import { createRule } from './ruleService.js';

const UA = 'FinancasApp/1.2 (local personal finance; company lookup opt-in)';
const COMPANY_SUFFIX = /\b(LDA|SA|UNIPESSOAL|SGPS|CRL|ACE|EIM|INC|LTD|GMBH|BV|NV|PLC|LLC|CORP)\b/;

export function normalizeCompanyName(name) {
  return String(name || '').toUpperCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 80);
}

function ensureCache(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS company_lookup_cache (
    query_key TEXT PRIMARY KEY, source TEXT NOT NULL,
    result_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}

function suggestCategory(text, db) {
  const spec = matchPortugueseEntitySpec(text);
  if (!spec) return null;
  const categories = db.prepare('SELECT id, name, type FROM categories').all();
  const id = resolveSemanticCategoryId(spec.semanticKey, categories);
  const cat = categories.find((c) => c.id === id);
  return cat ? { category_id: cat.id, category_name: cat.name, confidence: spec.confidence } : null;
}

async function fetchJson(url, fetchImpl) {
  // redirect:'error' fecha SSRF por redirecionamento da fonte fixa;
  // corpo lido em stream com teto (nunca carregar resposta gigante).
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw createHttpError(502, `Fonte externa respondeu ${res.status}.`);
  let text = '';
  if (res.body?.getReader) {
    const reader = res.body.getReader(); const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > 200000) { try { await reader.cancel(); } catch { /* socket ja fechado */ } throw createHttpError(502, 'Fonte externa respondeu demasiado.'); }
    }
    text += decoder.decode();
  } else {
    text = await res.text();
    if (text.length > 200000) throw createHttpError(502, 'Fonte externa respondeu demasiado.');
  }
  return JSON.parse(text);
}

// payload: { consent:true, name?, nipc?, person_id? }
export async function previewCompanyLookup(payload = {}, { fetchImpl = fetch } = {}) {
  if (payload.consent !== true) {
    throw createHttpError(400, 'Descoberta online é opt-in: confirma o consentimento para enviar só o nome/NIPC da empresa.');
  }
  const db = getDatabase();
  if (payload.person_id) {
    const person = db.prepare('SELECT name, type FROM people WHERE id = ?').get(payload.person_id);
    if (!person) throw createHttpError(404, 'Perfil não encontrado.');
    if (person.type !== 'ENTITY') {
      throw createHttpError(400, 'Descoberta online só para empresas/entidades, nunca pessoas.');
    }
  }
  const nipc = String(payload.nipc || '').replace(/\D/g, '');
  let name = normalizeCompanyName(payload.name);
  if (payload.person_id) {
    const profileName = normalizeCompanyName(db.prepare('SELECT name FROM people WHERE id = ?').get(payload.person_id).name);
    if (name && name !== profileName) throw createHttpError(400, 'Nome não corresponde ao perfil Entidade escolhido.');
    name = profileName;
  }
  if (!nipc && name.length < 3) throw createHttpError(400, 'Indica nome da empresa ou NIPC.');
  if (nipc && !/^\d{9}$/.test(nipc)) throw createHttpError(400, 'NIPC deve ter 9 dígitos.');
  // Nome sem sufixo de empresa exige perfil ENTITY (person_id) — evita
  // enviar nomes de pessoas por engano.
  if (!nipc && !payload.person_id && !COMPANY_SUFFIX.test(name)) {
    throw createHttpError(400, 'Sem sufixo de empresa (LDA/SA/...): escolhe um perfil Entidade ou indica o NIPC.');
  }
  ensureCache(db);
  const queryKey = nipc ? `nipc:${nipc}` : `name:${name}`;
  const cached = db.prepare("SELECT source, result_json FROM company_lookup_cache WHERE query_key = ? AND created_at > datetime('now','-30 days')").get(queryKey);
  if (cached) return { ...JSON.parse(cached.result_json), cached: true, sent: null };

  let result;
  if (nipc) {
    const data = await fetchJson(
      `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/PT/vat/${nipc}`, fetchImpl);
    const companyName = data.name && data.name !== '---' ? data.name : null;
    result = {
      source: 'VIES (Comissão Europeia, gratuito)', sent: { nipc },
      valid: Boolean(data.isValid), company_name: companyName,
      suggestion: companyName ? suggestCategory(companyName, db) : null
    };
  } else {
    const url = 'https://www.wikidata.org/w/api.php?action=wbsearchentities'
      + `&search=${encodeURIComponent(name)}&language=pt&format=json&limit=5`;
    const data = await fetchJson(url, fetchImpl);
    const hits = (data.search || []).map((h) => ({
      label: h.label, description: h.description || null, id: h.id
    }));
    const top = hits[0] || null;
    result = {
      source: 'Wikidata (CC0)', sent: { name }, valid: Boolean(top),
      company_name: top?.label || null, description: top?.description || null,
      alternatives: hits.slice(1),
      suggestion: top ? suggestCategory(`${top.label} ${top.description || ''}`, db) : null
    };
  }
  db.prepare('INSERT OR REPLACE INTO company_lookup_cache (query_key, source, result_json) VALUES (?, ?, ?)')
    .run(queryKey, result.source, JSON.stringify(result));
  return { ...result, cached: false };
}

// Confirmar: cria regra local keyword->categoria. Nada mais sai.
export function confirmCompanyLookup(payload = {}) {
  const keyword = normalizeCompanyName(payload.keyword || payload.company_name);
  const categoryId = Number(payload.category_id);
  if (keyword.length < 3 || !Number.isInteger(categoryId)) {
    throw createHttpError(400, 'Confirmação precisa de empresa e categoria.');
  }
  const db = getDatabase();
  const cat = db.prepare('SELECT id, name FROM categories WHERE id = ?').get(categoryId);
  if (!cat) throw createHttpError(404, 'Categoria não encontrada.');
  const rule = createRule({ keyword, category_id: categoryId, auto_type: 'EXPENSE' });
  return { rule_id: rule.id, keyword, category_name: cat.name };
}
