// Imports
import express from 'express';
import cors from 'cors';
import healthRoutes from './routes/healthRoutes.js';
import accountRoutes from './routes/accountRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import ruleRoutes from './routes/ruleRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import importRoutes from './routes/importRoutes.js';
import personRoutes from './routes/personRoutes.js';
import debtRoutes from './routes/debtRoutes.js';
import statsRoutes from './routes/statsRoutes.js';

// Helper Methods
function configureMiddleware(app) {
  const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
  app.use(cors({ origin: corsOrigin }));
  app.use(express.json());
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