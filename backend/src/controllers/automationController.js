// Imports
import * as automationService from '../services/automationService.js';
import * as organizationService from '../services/organizationService.js';
import * as cleanupService from '../services/cleanupService.js';
import * as calibrated from '../services/calibratedAutomationService.js';
import * as companyLookup from '../services/companyLookupService.js';
import * as rulesAudit from '../services/rulesAuditService.js';
import * as categoryRecommendations from '../services/categoryRecommendationsService.js';

// Main Logic
export function runAutoOrganize(req, res, next) {
  try { res.json(automationService.autoOrganize()); } catch (error) { next(error); }
}

export function runSafeAutomation(req, res, next) {
  try { res.json(organizationService.runSafeAutomation(req.body || {})); } catch (error) { next(error); }
}

export function getTriage(req, res, next) {
  try { res.json(organizationService.getTriageQueues()); } catch (error) { next(error); }
}

export function previewClassifyGroup(req, res, next) {
  try { res.json(organizationService.previewClassifyGroup(req.body || {})); } catch (error) { next(error); }
}

export function classifyGroup(req, res, next) {
  try { res.json(organizationService.classifyUncategorizedGroup(req.body || {})); } catch (error) { next(error); }
}

export function getSuggestions(req, res, next) {
  try { res.json(organizationService.getOrganizationSuggestions(Number(req.query.limit) || 200)); } catch (error) { next(error); }
}

export function applySuggestions(req, res, next) {
  try { res.json(organizationService.applyOrganizationSuggestions(req.body)); } catch (error) { next(error); }
}

export function undoBatch(req, res, next) {
  try { res.json(organizationService.undoOrganizationBatch(Number(req.params.batchId), { force: req.body?.force === true })); } catch (error) { next(error); }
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

export function getCleanupReport(req, res, next) {
  try { res.json(cleanupService.getCleanupReport()); } catch (error) { next(error); }
}

export function mergeAccounts(req, res, next) {
  try { res.json(cleanupService.mergeAccounts(req.body)); } catch (error) { next(error); }
}

export function mergePeople(req, res, next) {
  try { res.json(cleanupService.mergePeople(req.body)); } catch (error) { next(error); }
}

export function mergeCategories(req, res, next) {
  try { res.json(cleanupService.mergeCategories(req.body)); } catch (error) { next(error); }
}

export function mergeTags(req, res, next) {
  try { res.json(cleanupService.mergeTags(req.body)); } catch (error) { next(error); }
}

export function cleanupRules(req, res, next) {
  try { res.json(cleanupService.cleanupRules(req.body)); } catch (error) { next(error); }
}

export function resolveExactDuplicates(req, res, next) {
  try { res.json(cleanupService.resolveExactDuplicates(req.body)); } catch (error) { next(error); }
}

export function undoCleanupAction(req, res, next) {
  try { res.json(cleanupService.undoCleanupAction(Number(req.params.batchId))); } catch (error) { next(error); }
}

export function runCalibrated(req, res, next) {
  try { res.json(calibrated.runCalibratedAutomation(req.body || {})); } catch (error) { next(error); }
}
export function getExceptions(req, res, next) {
  try { res.json(calibrated.getExceptions({ cursor: req.query.cursor, limit: req.query.limit })); } catch (error) { next(error); }
}
export function batchReview(req, res, next) {
  try { res.json(calibrated.batchReview(req.body || {})); } catch (error) { next(error); }
}
export function groupsBulk(req, res, next) {
  try { res.json(calibrated.groupsBulk(req.body || {})); } catch (error) { next(error); }
}
export function groupDecision(req, res, next) {
  try { res.json(calibrated.groupDecision(req.body || {})); } catch (error) { next(error); }
}
export function getBacktest(req, res, next) {
  try { res.json(calibrated.getBacktest()); } catch (error) { next(error); }
}
export function getMetrics(req, res, next) {
  try { res.json(calibrated.getAutomationMetrics()); } catch (error) { next(error); }
}
export function undoRun(req, res, next) {
  try { res.json(calibrated.undoRun(Number(req.params.id), { force: req.body?.force === true })); } catch (error) { next(error); }
}

export async function previewCompanyLookup(req, res, next) {
  try { res.json(await companyLookup.previewCompanyLookup(req.body || {})); } catch (error) { next(error); }
}
export function confirmCompanyLookup(req, res, next) {
  try { res.json(companyLookup.confirmCompanyLookup(req.body || {})); } catch (error) { next(error); }
}

export function auditRules(req, res, next) {
  try { res.json(rulesAudit.auditSuspiciousRules()); } catch (error) { next(error); }
}

export function pauseAuditedRules(req, res, next) {
  try { res.json(rulesAudit.pauseSuspiciousRules(req.body || {})); } catch (error) { next(error); }
}

export function getCategoryRecommendations(req, res, next) {
  try { res.json(categoryRecommendations.getCategoryRecommendations()); } catch (error) { next(error); }
}
export function confirmCategoryRecommendation(req, res, next) {
  try { res.json(categoryRecommendations.confirmCategoryRecommendation(req.body || {})); } catch (error) { next(error); }
}
export function dismissCategoryRecommendation(req, res, next) {
  try { res.json(categoryRecommendations.dismissCategoryRecommendation(req.body || {})); } catch (error) { next(error); }
}
