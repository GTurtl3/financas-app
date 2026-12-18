// Imports
import { Router } from 'express';
import { getSecurityStatus } from '../services/securityService.js';

// --- Public API ---
export function createSecurityRouter(auth) {
  const router = Router();
  router.get('/status', (req, res) => res.json(getSecurityStatus(auth)));
  return router;
}
