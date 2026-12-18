// Imports
import * as tagService from '../services/tagService.js';

// Main Logic
export function getAll(req, res, next) {
  try {
    res.json(tagService.listTags());
  } catch (error) {
    next(error);
  }
}

export function create(req, res, next) {
  try {
    res.status(201).json(tagService.createTag(req.body));
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    res.json(tagService.updateTag(Number(req.params.id), req.body));
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    tagService.deleteTag(Number(req.params.id));
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}