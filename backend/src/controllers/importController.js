// Imports
import * as importService from '../services/importService.js';
import { createHttpError, requirePositiveInteger } from '../utils/validation.js';

// Main Logic
export function uploadStatement(req, res, next) {
  try {
    if (!req.file) {
      throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
    }

    const accountId = requirePositiveInteger(Number(req.body.account_id), 'account_id');
    const summary = importService.importStatementFile({
      accountId,
      fileBuffer: req.file.buffer,
      originalName: req.file.originalname,
      parserOverride: req.body.parser_type || null
    });

    res.status(201).json(summary);
  } catch (error) {
    next(error);
  }
}

export function getQuarantine(req, res, next) {
  try {
    const accountId = req.query.accountId ? Number(req.query.accountId) : null;
    res.json(importService.listQuarantine(accountId));
  } catch (error) {
    next(error);
  }
}

export function getQuarantineCount(req, res, next) {
  try {
    res.json(importService.getQuarantineCount());
  } catch (error) {
    next(error);
  }
}

export function resolveItem(req, res, next) {
  try {
    const { action, category_id, type } = req.body;
    const result = importService.resolveQuarantineItem(
      Number(req.params.id),
      action,
      { category_id, type }
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function bulkResolve(req, res, next) {
  try {
    const { ids, action } = req.body;
    const result = importService.bulkResolveQuarantine(ids, action);
    res.json(result);
  } catch (error) {
    next(error);
  }
}
export function getRuleSuggestions(req, res, next) {
  try { res.json(importService.suggestRules()); } catch (error) { next(error); }
}
