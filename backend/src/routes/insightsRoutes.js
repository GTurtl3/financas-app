// Imports
import { Router } from 'express';
import * as insights from '../services/insightsService.js';
import { createHttpError } from '../utils/validation.js';

const router = Router();

function parseYear(req) {
  const year = Number(req.query.year) || new Date().getFullYear();
  if (year < 2000 || year > 2100) throw createHttpError(400, 'Ano inválido.');
  return year;
}

router.get('/', (req, res, next) => {
  try { res.json(insights.getInsights()); } catch (e) { next(e); }
});
router.get('/annual', (req, res, next) => {
  try { res.json(insights.annualReport(parseYear(req))); } catch (e) { next(e); }
});
router.get('/annual.csv', (req, res, next) => {
  try {
    const year = parseYear(req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="financas-${year}.csv"`);
    res.send('\uFEFF' + insights.annualCsv(year));
  } catch (e) { next(e); }
});

export default router;
