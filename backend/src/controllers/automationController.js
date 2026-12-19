// Imports
import * as automationService from '../services/automationService.js';
import * as organizationService from '../services/organizationService.js';

// Main Logic
export function runAutoOrganize(req, res, next) {
  try { res.json(automationService.autoOrganize()); } catch (error) { next(error); }
}

export function getSuggestions(req, res, next) {
  try { res.json(organizationService.getOrganizationSuggestions(Number(req.query.limit) || 200)); } catch (error) { next(error); }
}

export function applySuggestions(req, res, next) {
  try { res.json(organizationService.applyOrganizationSuggestions(req.body)); } catch (error) { next(error); }
}

export function undoBatch(req, res, next) {
  try { res.json(organizationService.undoOrganizationBatch(Number(req.params.batchId))); } catch (error) { next(error); }
}
