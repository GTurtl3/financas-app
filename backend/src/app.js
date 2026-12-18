// Imports
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import healthRoutes from './routes/healthRoutes.js';
import accountRoutes from './routes/accountRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import ruleRoutes from './routes/ruleRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import importRoutes from './routes/importRoutes.js';
import personRoutes from './routes/personRoutes.js';
import debtRoutes from './routes/debtRoutes.js';
import statsRoutes from './routes/statsRoutes.js';
import backupRoutes from './routes/backupRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import insightsRoutes from './routes/insightsRoutes.js';
import automationRoutes from './routes/automationRoutes.js';
import tagRoutes from './routes/tagRoutes.js';
import planningRoutes from './routes/planningRoutes.js';
import budgetRoutes from './routes/budgetRoutes.js';
import { createLocalAccessGuard } from './middleware/localAccessGuard.js';

// Helper Methods
function resolveStrictCorsOrigin() {
  const origin = (process.env.CORS_ORIGIN || 'http://localhost:5173').trim();
  if (origin === '*') {
    throw new Error('Configuração insegura: CORS_ORIGIN não pode ser "*".');
  }
  return origin;
}

function configureMiddleware(app) {
  const allowedOrigin = resolveStrictCorsOrigin();
  app.use(helmet());
  app.use(createLocalAccessGuard({
    configuredOrigin: allowedOrigin,
    apiToken: process.env.API_TOKEN || ''
  }));
  app.use(cors({ origin: allowedOrigin }));
  app.use(express.json({ limit: '1mb' }));
}

function registerRoutes(app) {
  app.use('/api/health', healthRoutes);
  app.use('/api/accounts', accountRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/rules', ruleRoutes);
  app.use('/api/transactions', transactionRoutes);
  app.use('/api/imports', importRoutes);
  app.use('/api/people', personRoutes);
  app.use('/api/debts', debtRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/backup', backupRoutes);
  app.use('/api/audit', auditRoutes);
  app.use('/api/insights', insightsRoutes);
  app.use('/api/automation', automationRoutes);
  app.use('/api/tags', tagRoutes);
  app.use('/api/planning', planningRoutes);
  app.use('/api/budgets', budgetRoutes);
}

function registerErrorHandlers(app) {
  app.use((req, res) => {
    res.status(404).json({ error: 'Endpoint não encontrado.' });
  });

  app.use((err, req, res, next) => {
    console.error('[Erro API]:', err.message);
    res.status(err.status || 500).json({
      error: err.message || 'Erro interno do servidor.'
    });
  });
}

// Main Logic
export function createApp() {
  const app = express();
  configureMiddleware(app);
  registerRoutes(app);
  registerErrorHandlers(app);
  return app;
}