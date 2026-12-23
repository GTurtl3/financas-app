import { undoAuditEntry } from '../services/auditService.js';
// Imports
import * as transactionService from '../services/transactionService.js';

// Helper Methods 
export function getUncategorizedGroups(req, res, next) {
  try {
    const result = transactionService.getUncategorizedGroups();
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function bulkUpdate(req, res, next) {
  try {
    const result = transactionService.bulkUpdateTransactions(req.body);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function bulkDelete(req, res, next) {
  try { res.json(transactionService.bulkDeleteTransactions(req.body)); } catch (error) { next(error); }
}

export function autoLinkUndo(req, res, next) {
  try {
    res.json(transactionService.undoAutoLinkTransfers(req.body?.batch_id, { force: req.body?.force === true }));
  } catch (error) {
    next(error);
  }
}

export function previewInternalTransfers(req, res, next) {
  try { res.json(transactionService.previewInternalTransferPairs()); } catch (error) { next(error); }
}

export function autoLinkTransfers(req, res, next) {
  try {
    const result = transactionService.autoLinkTransferPairs(req.body || {});
    res.json(result);
  } catch (error) {
    next(error);
  }
}

// Main Logic
export function getAll(req, res, next) {
  try {
    const result = transactionService.listTransactions(req.query);
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function getOne(req, res, next) {
  try {
    const tx = transactionService.getTransactionById(Number(req.params.id));
    res.json(tx);
  } catch (error) {
    next(error);
  }
}

export function create(req, res, next) {
  try {
    const created = transactionService.createTransaction(req.body);
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
}

export function createTransfer(req, res, next) {
  try {
    const pair = transactionService.createInternalTransfer(req.body);
    res.status(201).json(pair);
  } catch (error) {
    next(error);
  }
}

export function linkPair(req, res, next) {
  try {
    const { transaction_a_id, transaction_b_id, mode } = req.body;
    const pair = transactionService.linkTransactions(
      Number(transaction_a_id),
      Number(transaction_b_id),
      mode
    );
    res.json(pair);
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    const updated = transactionService.updateTransaction(Number(req.params.id), req.body);
    res.json(updated);
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    transactionService.deleteTransaction(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}
export function bulkUndo(req, res, next) {
  try {
    res.json(undoAuditEntry(Number(req.body.batch_id), { force: req.body?.force === true }));
  } catch (error) { next(error); }
}
