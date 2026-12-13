// Imports
import * as ruleService from '../services/ruleService.js';

// Main Logic
export function getAll(req, res, next) {
  try {
    res.json(ruleService.listRules());
  } catch (error) {
    next(error);
  }
}

export function create(req, res, next) {
  try {
    const created = ruleService.createRule(req.body);
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    const updated = ruleService.updateRule(Number(req.params.id), req.body);
    res.json(updated);
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    ruleService.deleteRule(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

export function applyRetroactively(req, res, next) {
  try {
    const summary = ruleService.applyRulesToUncategorized();
    res.json(summary);
  } catch (error) {
    next(error);
  }
}