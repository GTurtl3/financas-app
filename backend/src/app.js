// Imports
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import healthRoutes from './routes/healthRoutes.js';
import accountRoutes from './routes/accountRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import ruleRoutes from './routes/ruleRoutes.js';
import transactionRoutes from './routes/transactionRoutes.js';
import { createImportRouter } from './routes/importRoutes.js';
import personRoutes from './routes/personRoutes.js';
import debtRoutes from './routes/debtRoutes.js';
import statsRoutes from './routes/statsRoutes.js';
import { createBackupRouter } from './routes/backupRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import insightsRoutes from './routes/insightsRoutes.js';
import automationRoutes from './routes/automationRoutes.js';
import tagRoutes from './routes/tagRoutes.js';
import planningRoutes from './routes/planningRoutes.js';
import budgetRoutes from './routes/budgetRoutes.js';
import netWorthRoutes from './routes/netWorthRoutes.js';
import goalRoutes from './routes/goalRoutes.js';
import investmentRoutes from './routes/investmentRoutes.js';
import loanRoutes from './routes/loanRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import { createLocalAccessGuard, parseAllowedHosts, NATIVE_ORIGINS } from './middleware/localAccessGuard.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createLocalAuth } from './auth/localAuth.js';
import { createApiTokens } from './auth/apiTokens.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createSecurityRouter } from './routes/securityRoutes.js';
import { createVaultRouter } from './routes/vaultRoutes.js';
import { createVaultGate, flushVault } from './services/vaultService.js';
import { isDatabaseWriteGateClosed, resolveDatabasePath } from './db/database.js';
import { modules, listModules, API_VERSION } from './modules/registry.js';

// Helper Methods
function resolveStrictCorsOrigin() {
  const origin = (process.env.CORS_ORIGIN || 'http://localhost:5173').trim();
  if (origin === '*') {
    throw new Error('Configuração insegura: CORS_ORIGIN não pode ser "*".');
  }
  return origin;
}

function configureMiddleware(app, auth) {
  const allowedOrigin = resolveStrictCorsOrigin();
  const extraOrigin = (process.env.ALLOWED_ORIGIN || '').trim();
  if (extraOrigin === '*') {
    throw new Error('Configuração insegura: ALLOWED_ORIGIN não pode ser "*".');
  }
  const origins = [...new Set([allowedOrigin, ...(extraOrigin ? [extraOrigin] : []), ...NATIVE_ORIGINS])];
  if (process.env.TRUST_PROXY === 'loopback') app.set('trust proxy', 'loopback');
  app.use(helmet());
  app.use((req, res, next) => {
    req.requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(createLocalAccessGuard({
    configuredOrigin: origins,
    apiToken: process.env.API_TOKEN || '',
    allowedHosts: parseAllowedHosts(process.env.ALLOWED_HOSTS || '')
  }));
  app.use(cors({ origin: origins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  // Corpo JSON tem de ser objeto: null/array/escalar rebentava serviços
  // com 500. Uploads multipart não passam por aqui (content-type próprio).
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS', 'DELETE'].includes(req.method)) return next();
    if (req.body === undefined || (typeof req.body === 'object' && req.body !== null && !Array.isArray(req.body))) {
      return next();
    }
    return res.status(400).json({ error: 'O corpo do pedido deve ser um objeto JSON.' });
  });
  // O GET /auth/status fica fora: o frontend verifica-o periodicamente
  // para mostrar o ecrã de bloqueio por inatividade.
  const authLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000, max: 20,
    skip: (req) => req.method === 'GET' && req.path === '/status'
  });
  app.use('/api/auth', authLimiter);
  app.use('/api/v1/auth', authLimiter);
  app.use('/auth/bootstrap', authLimiter);
  // Bootstrap do launcher: código de uso único (60s) -> cookie de sessão.
  app.get('/auth/bootstrap', (req, res) => {
    if (auth.disabled || auth.redeemBootstrap(req, res, req.query.code)) {
      return res.redirect('/');
    }
    return res.status(401).json({ error: 'Código de arranque inválido ou expirado. Abre a app pelo launcher outra vez.' });
  });
  const authRouter = createAuthRouter(auth);
  app.use('/api/auth', authRouter);
  app.use(`/api/${API_VERSION}/auth`, authRouter);
  const vaultRouter = createVaultRouter(auth);
  app.use('/api/vault', vaultRouter);
  app.use(`/api/${API_VERSION}/vault`, vaultRouter);
  // Teto global generoso por IP antes da autorização; limites finos
  // por token/rota continuam nos middlewares próprios.
  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 1000, standardHeaders: true, legacyHeaders: false }));
  app.use('/api', auth.requireAuth);
  if (auth.apiTokens) app.use('/api', auth.apiTokens.middleware);
  app.use('/api', createVaultGate());
  // Restauro em curso: escritas HTTP recebem 503 (o pedido de restauro já
  // passou este middleware quando o gate fechou; um segundo também é 503).
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !isDatabaseWriteGateClosed()) return next();
    return res.status(503).json({
      error: 'Restauro em curso. Aguarda um momento e tenta outra vez.',
      code: 'RESTORE_IN_PROGRESS'
    });
  });
  // Escrita em modo Cofre só é durável depois de persistir o .vault:
  // flush antes de responder a pedidos que alteram estado.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const originalEnd = res.end.bind(res);
    let flushed = false;
    res.end = (...args) => {
      if (!flushed) {
        flushed = true;
        try {
          flushVault();
        } catch (error) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            return originalEnd(JSON.stringify({
              error: 'A alteração ficou em memória, mas a persistência do Cofre está pendente. Não repitas a operação; verifica o disco e tenta guardar outra vez.'
            }));
          }
        }
      }
      return originalEnd(...args);
    };
    return next();
  });
  // Deletes em massa exigem step-up: API_TOKEN de máquina sozinho não
  // chega (sem sessão reautenticada é recusado). Sem PIN definido não
  // há como reautenticar, por isso allowWhenPinNotSet — com PIN, a
  // janela de 5 min aplica-se como nas outras operações sensíveis.
  const bulkDeleteStepUp = auth.requireRecentAuth({ allowWhenPinNotSet: true });
  // Critério: operações em massa, destrutivas com cascata, merges, undos
  // que apagam/repõem em lote e aplicações automáticas sobre muitos
  // movimentos. Token de máquina sozinho não chega para nenhuma.
  const STEP_UP_POST_PATHS = new Set([
    '/transactions/bulk-delete',
    '/transactions/auto-link-transfers',
    '/automation/apply',
    '/automation/triage/classify-group',
    '/automation/auto-organize',
    '/automation/duplicates/exact-resolve',
    '/automation/duplicates/resolve',
    '/automation/rules/cleanup',
    '/automation/accounts/merge',
    '/automation/people/merge',
    '/automation/categories/merge',
    '/automation/tags/merge',
    '/imports/quarantine/bulk-resolve',
    '/rules/apply',
    '/debts/settlements/bulk',
    '/people/bulk'
  ]);
  const STEP_UP_PATTERNS = [
    { method: 'PATCH', pattern: /^\/transactions\/bulk$/ },
    { method: 'POST', pattern: /^\/people\/\d+\/link-transactions$/ },
    // Undos destrutivos/em lote (repõem ou apagam muitos registos).
    { method: 'POST', pattern: /^\/(audit\/\d+\/undo|automation\/undo\/\d+|automation\/duplicates\/undo\/\d+|automation\/cleanup\/undo\/\d+|transactions\/bulk-undo|transactions\/auto-link-undo|people\/bulk-undo|people\/delete-undo|imports\/quarantine\/bulk-undo)$/ },
    // Deletes com cascata (filhos apagados ou referências anuladas em lote).
    { method: 'DELETE', pattern: /^\/(accounts|categories|tags|people|goals|investments|loans)\/\d+$/ }
  ];
  app.use('/api', (req, res, next) => {
    const pathOnly = req.path.replace(/^\/v1(?=\/)/, '');
    const needsStepUp = (req.method === 'POST' && STEP_UP_POST_PATHS.has(pathOnly))
      || STEP_UP_PATTERNS.some(({ method, pattern }) => req.method === method && pattern.test(pathOnly));
    if (!needsStepUp) return next();
    return bulkDeleteStepUp(req, res, next);
  });
  const securityRouter = createSecurityRouter(auth);
  app.use('/api/security', securityRouter);
  app.use(`/api/${API_VERSION}/security`, securityRouter);
}

// Backup/importação são factories: backup precisa do auth para o
// step-up (requireRecentAuth) das operações sensíveis.
function routersByName(auth) {
  return {
    healthRoutes, accountRoutes, categoryRoutes, ruleRoutes, transactionRoutes,
    importRoutes: createImportRouter(), personRoutes, debtRoutes, statsRoutes,
    backupRoutes: createBackupRouter(auth),
    auditRoutes, insightsRoutes, automationRoutes, tagRoutes, planningRoutes,
    budgetRoutes, netWorthRoutes, goalRoutes, investmentRoutes, loanRoutes, reportRoutes
  };
}

// Contrato OpenAPI mínimo do agente (docs/api.md tem o detalhe).
function openApiSpec() {
  const bearer = [{ bearerAuth: [] }];
  const get = (summary) => ({ get: { summary, security: bearer, responses: { 200: { description: 'OK' }, 401: { description: 'Token inválido' }, 403: { description: 'Âmbito insuficiente' }, 429: { description: 'Rate limit' } } } });
  return {
    openapi: '3.1.0',
    info: { title: 'Finanças API', version: API_VERSION, description: 'Acessos por âmbito: read (agregados), write, admin. Authorization: Bearer fin_…' },
    servers: [{ url: '/api/v1' }],
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
    paths: {
      '/health': get('Estado'), '/modules': get('Módulos'), '/openapi.json': get('Este contrato'),
      '/stats/dashboard': get('Agregado dashboard (read)'), '/stats/overview': get('Agregado overview (read)'),
      '/stats/periods': get('Agregados por período (read)'),
      '/net-worth/summary': get('Património líquido (read)'),
      '/insights': get('Insights agregados (read)'), '/insights/annual': get('Insights anuais (read)'),
      '/reports/monthly': get('Relatório mensal agregado (read)'),
      '/reports/annual': get('Relatório anual agregado (read)'),
      '/reports/irs': get('Resumo IRS agregado (read)'),
      '/reports/subscriptions-cost': get('Custo anual de subscrições (read)'),
      '/automation/triage': get('Triagem em 4 filas com contadores honestos (write)'),
      '/accounts/{id}/checkpoints': {
        ...get('Checkpoints de saldo da conta com divergência por intervalo (cêntimos)'),
        post: { summary: 'Criar checkpoint de saldo manual (write)', security: bearer,
          responses: { 201: { description: 'Checkpoint criado' }, 400: { description: 'Payload inválido' }, 404: { description: 'Conta não encontrada' } } }
      }
    }
  };
}

function registerRoutes(app, auth) {
  const routers = routersByName(auth);
  // Rotas atuais em /api/* e alias versionado /api/v1/* (mesmos routers),
  // para o agente e clientes futuros terem um contrato estável.
  for (const prefix of ['/api', `/api/${API_VERSION}`]) {
    app.get(`${prefix}/openapi.json`, (req, res) => res.json(openApiSpec()));
    app.get(`${prefix}/modules`, (req, res) => {
      res.json({ apiVersion: API_VERSION, modules: listModules() });
    });
    for (const mod of modules) {
      if (!mod.enabled) continue;
      for (const route of mod.routes) {
        app.use(`${prefix}${route.mount}`, routers[route.router]);
      }
    }
  }
}

function registerStaticFrontend(app) {
  // Empacotamento (Docker/instalador): o backend serve o frontend compilado
  // na mesma origem — sem Vite, sem CORS, um só processo/porta.
  const staticDir = process.env.STATIC_DIR || '';
  if (!staticDir) return;
  const indexFile = path.join(staticDir, 'index.html');
  if (!fs.existsSync(indexFile)) return;
  app.use(express.static(staticDir, {
    index: false,
    maxAge: '1h',
    setHeaders(res, filePath) {
      // Shell e service worker nunca em cache HTTP: sem isto o browser
      // pode mostrar a UI antiga depois de atualizar o contentor.
      if (/\.(?:html)$/.test(filePath) || filePath.endsWith('sw.js')
        || filePath.endsWith('manifest.webmanifest')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (/\.(?:js|css|png|svg|woff2?)$/.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
    }
  }));
  app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (req.method !== 'GET') return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(indexFile);
  });
}

export function databaseErrorMessage(error) {
  if (error?.code === 'SQLITE_READONLY'
    || /readonly database/i.test(error?.message || '')) {
    return 'A base de dados está só de leitura (permissões do volume). Os dados não foram perdidos: atualiza a app e recria o contentor (docker compose pull && docker compose up -d --force-recreate).';
  }
  return null;
}

function registerErrorHandlers(app) {
  app.use((req, res) => {
    res.status(404).json({ error: 'Endpoint não encontrado.' });
  });

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    console.error(`[Erro API ${req.requestId || '-'}]:`, err.message);
    res.status(status).json({
      error: databaseErrorMessage(err) || (status < 500 ? err.message : 'Erro interno do servidor.'),
      request_id: req.requestId || null,
      ...(status < 500 && err.code ? { code: err.code } : {}),
      ...(status < 500 && err.details ? { details: err.details } : {})
    });
  });
}

// Main Logic
export function createApp(options = {}) {
  const app = express();
  const databasePath = options.auth?.databasePath || resolveDatabasePath();
  const auth = createLocalAuth({
    databasePath,
    apiTokens: createApiTokens({ databasePath }),
    disabled: process.env.AUTH_DISABLED === '1',
    apiToken: process.env.API_TOKEN || '',
    ...options.auth
  });
  app.locals.auth = auth;
  configureMiddleware(app, auth);
  registerRoutes(app, auth);
  registerStaticFrontend(app);
  registerErrorHandlers(app);
  return app;
}