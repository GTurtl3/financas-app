// Imports
import * as statsService from '../services/statsService.js';

// Main Logic
export function getDashboard(req, res, next) {
  try {
    res.json(statsService.getDashboardSummary(req.query));
  } catch (error) {
    next(error);
  }
}

export function getOverview(req, res, next) {
  try {
    res.json(statsService.getStatsOverview(req.query));
  } catch (error) {
    next(error);
  }
}

export function getPeriods(req, res, next) {
  try {
    res.json(statsService.getPeriodsStats(req.query));
  } catch (error) {
    next(error);
  }
}