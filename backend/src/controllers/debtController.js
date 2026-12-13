// Imports
import * as debtService from '../services/debtService.js';

// Main Logic
export function getAll(req, res, next) {
  try {
    res.json(debtService.listDebts(req.query));
  } catch (error) {
    next(error);
  }
}

export function createAvulsa(req, res, next) {
  try {
    res.status(201).json(debtService.createAvulsaDebt(req.body));
  } catch (error) {
    next(error);
  }
}

export function splitTransaction(req, res, next) {
  try {
    res.status(201).json(debtService.splitTransaction(req.body));
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    res.json(debtService.updateDebt(Number(req.params.id), req.body));
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    debtService.deleteDebt(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

export function createSettlement(req, res, next) {
  try {
    res.status(201).json(debtService.createSettlement(req.body));
  } catch (error) {
    next(error);
  }
}

export function createBulkSettlements(req, res, next) {
  try {
    res.status(201).json(debtService.createBulkSettlements(req.body));
  } catch (error) {
    next(error);
  }
}

export function removeSettlement(req, res, next) {
  try {
    debtService.deleteSettlement(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}