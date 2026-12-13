// Imports
import express from 'express';
import cors from 'cors';
import healthRoutes from './routes/healthRoutes.js';

// Helper Methods
function configureMiddleware(app) {
  const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
  app.use(cors({ origin: corsOrigin }));
  app.use(express.json());
}

function registerRoutes(app) {
  app.use('/api/health', healthRoutes);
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