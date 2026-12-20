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

export function dismissDuplicate(req, res, next) {
  try { res.json(organizationService.dismissDuplicate(req.body)); } catch (error) { next(error); }
}

export function resolveDuplicates(req, res, next) {
  try { res.json(organizationService.resolveDuplicates(req.body)); } catch (error) { next(error); }
}

export function undoDuplicateAction(req, res, next) {
  try { res.json(organizationService.undoDuplicateAction(Number(req.params.batchId))); } catch (error) { next(error); }
}

export function dismissRecurring(req, res, next) {
  try { res.json(organizationService.dismissRecurring(req.body)); } catch (error) { next(error); }
}

export function createRecurringCandidate(req, res, next) {
  try { res.json(organizationService.createRecurringFromCandidate(req.body)); } catch (error) { next(error); }
}
