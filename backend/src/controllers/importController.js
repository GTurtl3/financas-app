// Imports
import * as importService from '../services/importService.js';
import { createHttpError, requirePositiveInteger } from '../utils/validation.js';

// Helper Methods
function parseMapping(raw) {
  if (!raw) return null;
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch { throw createHttpError(400, 'Mapeamento de colunas inválido.'); }
}

// Main Logic
export async function previewStatement(req, res, next) {
  try {
    if (!req.file) throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
    res.json(await importService.previewStatementFileAsync({
      fileBuffer: req.file.buffer,
      originalName: req.file.originalname,
      mapping: parseMapping(req.body.mapping),
      profileId: req.body.profile_id || null,
      accountId: req.body.account_id ? Number(req.body.account_id) : null
    }));
  } catch (error) { next(error); }
}

export function getProfiles(req, res, next) {
  try { res.json(importService.listImportProfiles()); } catch (error) { next(error); }
}

export function createProfile(req, res, next) {
  try { res.status(201).json(importService.saveImportProfile(req.body || {})); } catch (error) { next(error); }
}

export function removeProfile(req, res, next) {
  try { res.json(importService.deleteImportProfile(req.params.id)); } catch (error) { next(error); }
}
export async function uploadStatement(req, res, next) {
  try {
    if (!req.file) {
      throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
    }

    const accountId = requirePositiveInteger(Number(req.body.account_id), 'account_id');
    const summary = await importService.importStatementFileAsync({
      accountId,
      fileBuffer: req.file.buffer,
      originalName: req.file.originalname,
      parserOverride: req.body.parser_type || null,
      mapping: parseMapping(req.body.mapping),
      profileId: req.body.profile_id || null,
      saveProfileName: req.body.save_profile_name || null
    });

    res.status(201).json(summary);
  } catch (error) {
    next(error);
  }
}

export function getQuarantine(req, res, next) {
  try {
    res.json(importService.listQuarantine({
      accountId: req.query.accountId ? Number(req.query.accountId) : null,
      year: req.query.year || null,
      minConfidence: req.query.minConfidence || null,
      recommendation: req.query.recommendation || null,
      search: req.query.search || null
    }));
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

function batchFiles(req) {
  const files = req.files?.length ? req.files : (req.file ? [req.file] : []);
  if (!files.length) throw createHttpError(400, 'Nenhum ficheiro foi enviado.');
  return files.map((f) => ({ fileBuffer: f.buffer, originalName: f.originalname }));
}

export async function previewBatch(req, res, next) {
  try {
    res.json(await importService.previewBatchAsync({
      files: batchFiles(req),
      mapping: parseMapping(req.body.mapping),
      profileId: req.body.profile_id || null,
      accountId: req.body.account_id ? Number(req.body.account_id) : null
    }));
  } catch (error) { next(error); }
}

export async function uploadBatch(req, res, next) {
  try {
    const accountId = req.body.account_id ? requirePositiveInteger(Number(req.body.account_id), 'account_id') : null;
    const summary = await importService.importBatchAsync({
      accountId,
      files: batchFiles(req),
      mapping: parseMapping(req.body.mapping),
      profileId: req.body.profile_id || null,
      createDetectedAccount: req.body.create_detected_account === '1' || req.body.create_detected_account === 'true'
    });
    res.status(201).json(summary);
  } catch (error) { next(error); }
}

export function bulkUndo(req, res, next) {
  try { res.json(importService.undoQuarantineBulk(req.body?.batch_id)); } catch (error) { next(error); }
}
