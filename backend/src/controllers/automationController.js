// Imports
import * as automationService from '../services/automationService.js';

// Main Logic
export function runAutoOrganize(req, res, next) {
  try {
    const summary = automationService.autoOrganize();
    res.json(summary);
  } catch (error) {
    next(error);
  }
}