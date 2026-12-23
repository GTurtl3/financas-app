// Heartbeat de atividade real: o auto-lock conta inatividade do
// utilizador, não ausência de pedidos à API. Só há heartbeat se houve
// interação nova desde o último envio, com a página visível e a
// sessão desbloqueada — polling sozinho nunca mantém a sessão viva.
export function shouldSendActivity({ lastActivityAt, lastSentAt, now, visible, authenticated, locked }) {
  return Boolean(visible && authenticated && !locked
    && lastActivityAt > 0 && lastActivityAt > lastSentAt && now >= lastActivityAt);
}
