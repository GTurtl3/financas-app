// Imports
import * as personService from '../services/personService.js';

// Main Logic
export function getAll(req, res, next) {
  try {
    res.json(personService.listPeople());
  } catch (error) {
    next(error);
  }
}

export function discover(req, res, next) {
  try {
    res.json(personService.discoverProfiles());
  } catch (error) {
    next(error);
  }
}

export function cleanupPreview(req, res, next) {
  try { res.json(personService.previewProfileCleanup()); } catch (error) { next(error); }
}

export function cleanupApply(req, res, next) {
  try { res.json(personService.applyProfileCleanup(req.body || {})); } catch (error) { next(error); }
}

export function cleanupUndo(req, res, next) {
  try { res.json(personService.undoProfileCleanup(req.body?.batch_id)); } catch (error) { next(error); }
}

export function bulkCreate(req, res, next) {
  try {
    res.status(201).json(personService.bulkCreateProfiles(req.body));
  } catch (error) {
    next(error);
  }
}

export function getOne(req, res, next) {
  try {
    res.json(personService.getPersonDetails(Number(req.params.id)));
  } catch (error) {
    next(error);
  }
}

export function getSuggestions(req, res, next) {
  try {
    res.json(personService.getSuggestedTransactionsForPerson(Number(req.params.id)));
  } catch (error) {
    next(error);
  }
}

export function getLinkableTransactions(req, res, next) {
  try {
    res.json(personService.getLinkableTransactionsForPerson(
      Number(req.params.id),
      req.query.search,
      { limit: req.query.limit, offset: req.query.offset }
    ));
  } catch (error) {
    next(error);
  }
}

export function linkTransactions(req, res, next) {
  try {
    const result = personService.linkTransactionsToPerson(
      Number(req.params.id),
      req.body
    );
    res.json(result);
  } catch (error) {
    next(error);
  }
}

export function create(req, res, next) {
  try {
    res.status(201).json(personService.createPerson(req.body));
  } catch (error) {
    next(error);
  }
}

export function update(req, res, next) {
  try {
    res.json(personService.updatePerson(Number(req.params.id), req.body));
  } catch (error) {
    next(error);
  }
}

export function remove(req, res, next) {
  try {
    const confirm = req.body?.confirm === true || req.query?.confirm === 'true';
    res.json(personService.deletePerson(Number(req.params.id), { confirm }));
  } catch (error) {
    next(error);
  }
}
export function deleteUndo(req, res, next) {
  try {
    res.json(personService.undoDeletePerson(req.body?.batch_id));
  } catch (error) {
    next(error);
  }
}
export function bulkUndo(req, res, next) {
  try {
    res.json(personService.undoBulkCreateProfiles(req.body?.batch_id));
  } catch (error) {
    next(error);
  }
}
