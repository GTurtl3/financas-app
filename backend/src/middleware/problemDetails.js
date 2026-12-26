// Imports
// (sem dependências: só transforma a resposta de erro)

// Problem Details (RFC 9457)
// Converte respostas de erro 4xx/5xx da API para
// application/problem+json, mantendo o campo `error` existente
// para compatibilidade com o frontend atual.
const TITLES = {
  400: 'Pedido inválido', 401: 'Não autenticado', 403: 'Sem permissão',
  404: 'Não encontrado', 409: 'Conflito', 422: 'Dados inválidos',
  429: 'Pedidos a mais', 500: 'Erro interno', 503: 'Indisponível'
};

export function toProblemDetails(status, body, req) {
  const detail = typeof body?.error === 'string'
    ? body.error
    : (TITLES[status] || 'Erro');
  return {
    ...body,
    type: 'about:blank',
    title: TITLES[status] || 'Erro',
    status,
    detail,
    instance: req?.originalUrl || req?.url || null,
    traceId: req?.requestId || body?.request_id || null,
    error: detail
  };
}

export function problemDetails() {
  return (req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 400 && body && typeof body === 'object'
        && !Array.isArray(body) && req.path.startsWith('/api')) {
        res.setHeader('Content-Type', 'application/problem+json');
        return originalJson(toProblemDetails(res.statusCode, body, req));
      }
      return originalJson(body);
    };
    return next();
  };
}
