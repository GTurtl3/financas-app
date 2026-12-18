import { Router } from 'express';
import * as reportService from '../services/reportService.js';
const router = Router();
const wrap = (fn) => (req, res, next) => { try { res.json(fn(req)); } catch (e) { next(e); } };
router.get('/monthly', wrap((req) => reportService.periodReport(req.query.year, req.query.month)));
router.get('/annual', wrap((req) => reportService.periodReport(req.query.year)));
router.get('/irs', wrap((req) => reportService.irsSummary(req.query.year)));
router.get('/subscriptions-cost', wrap(() => reportService.subscriptionsAnnualCost()));
router.post('/simulators/compound', wrap((req) => reportService.compoundInterest(req.body || {})));
router.get('/export.csv', (req, res, next) => {
  try {
    const csv = reportService.reportCsv(req.query.year, req.query.month || null);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="relatorio.csv"');
    res.send(csv);
  } catch (e) { next(e); }
});
export default router;
