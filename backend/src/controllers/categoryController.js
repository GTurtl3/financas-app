// Imports
import * as categoryService from '../services/categoryService.js';

// Main Logic
export function getAll(req, res, next) {
  try {
    const categories = categoryService.listCategories(req.query.type || null);
    res.json(categories);
  } catch (error) {
    next(error);
  }
}

export function create(req, res, next) {
  try {
    const created = categoryService.createCategory(req.body);
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    const updated = categoryService.updateCategory(Number(req.params.id), req.body);
    res.json(updated);
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    categoryService.deleteCategory(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}