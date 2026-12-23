// Imports
import * as accountService from '../services/accountService.js';

// Main Logic
export function getAll(req, res, next) {
  try {
    const accounts = accountService.listAccounts();
    res.json(accounts);
  } catch (error) {
    next(error);
  }
}

export function getOne(req, res, next) {
  try {
    const account = accountService.getAccountById(Number(req.params.id));
    res.json(account);
  } catch (error) {
    next(error);
  }
}

export function create(req, res, next) {
  try {
    const created = accountService.createAccount(req.body);
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    const updated = accountService.updateAccount(Number(req.params.id), req.body);
    res.json(updated);
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    accountService.deleteAccount(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}
export function listCheckpoints(req, res, next) {
  try {
    res.json(accountService.listAccountCheckpoints(Number(req.params.id)));
  } catch (error) { next(error); }
}

export function createCheckpoint(req, res, next) {
  try {
    res.status(201).json(
      accountService.createAccountCheckpoint(Number(req.params.id), req.body));
  } catch (error) { next(error); }
}
