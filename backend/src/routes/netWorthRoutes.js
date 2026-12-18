// Imports
import { Router } from 'express';
import * as netWorthService from '../services/netWorthService.js';

const router = Router();
const wrap = (fn) => (req, res, next) => { try { res.json(fn(req)); } catch (e) { next(e); } };

router.get('/summary', wrap(() => netWorthService.getSummary()));
router.get('/items', wrap(() => netWorthService.listItems()));
router.post('/items', (req, res, next) => { try { res.status(201).json(netWorthService.createItem(req.body || {})); } catch (e) { next(e); } });
router.put('/items/:id', wrap((req) => netWorthService.updateItem(Number(req.params.id), req.body || {})));
router.delete('/items/:id', wrap((req) => netWorthService.deleteItem(Number(req.params.id))));
router.get('/snapshots', wrap(() => netWorthService.listSnapshots()));
router.post('/snapshots', (req, res, next) => { try { res.status(201).json(netWorthService.createSnapshot(req.body?.date)); } catch (e) { next(e); } });

export default router;
