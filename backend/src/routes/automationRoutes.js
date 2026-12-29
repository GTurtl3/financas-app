// Imports
import { Router } from 'express';
import * as automationController from '../controllers/automationController.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

// Variables
const router = Router();

// Routes
router.post('/auto-organize', automationController.runAutoOrganize);
router.post('/run-safe', automationController.runSafeAutomation);
router.post('/run', automationController.runCalibrated);
router.get('/exceptions', automationController.getExceptions);
router.post('/batch-review', automationController.batchReview);
router.post('/groups-bulk', automationController.groupsBulk);
router.post('/group-decision', automationController.groupDecision);
router.get('/backtest', automationController.getBacktest);
router.get('/metrics', automationController.getMetrics);
router.post('/runs/:id/undo', automationController.undoRun);
router.get('/suggestions', automationController.getSuggestions);
router.get('/triage', automationController.getTriage);
router.post('/triage/classify-preview', automationController.previewClassifyGroup);
router.post('/triage/classify-group', automationController.classifyGroup);
router.post('/apply', automationController.applySuggestions);
router.post('/undo/:batchId', automationController.undoBatch);
router.post('/duplicates/dismiss', automationController.dismissDuplicate);
router.post('/duplicates/resolve', automationController.resolveDuplicates);
router.post('/duplicates/undo/:batchId', automationController.undoDuplicateAction);
router.post('/recurring-candidates/dismiss', automationController.dismissRecurring);
router.post('/recurring-candidates/create', automationController.createRecurringCandidate);

router.get('/cleanup-report', automationController.getCleanupReport);
router.post('/accounts/merge', automationController.mergeAccounts);
router.post('/people/merge', automationController.mergePeople);
router.post('/categories/merge', automationController.mergeCategories);
router.post('/tags/merge', automationController.mergeTags);
router.post('/rules/cleanup', automationController.cleanupRules);
router.get('/category-recommendations', automationController.getCategoryRecommendations);
router.post('/category-recommendations/confirm', automationController.confirmCategoryRecommendation);
router.post('/category-recommendations/dismiss', automationController.dismissCategoryRecommendation);
router.get('/rules/audit', automationController.auditRules);
router.post('/rules/audit/pause', automationController.pauseAuditedRules);
router.post('/duplicates/exact-resolve', automationController.resolveExactDuplicates);
router.post('/cleanup/undo/:batchId', automationController.undoCleanupAction);

router.post('/company-lookup/preview', createRateLimiter({ windowMs: 60 * 1000, max: 20 }), automationController.previewCompanyLookup);
router.post('/company-lookup/confirm', automationController.confirmCompanyLookup);

export default router;
