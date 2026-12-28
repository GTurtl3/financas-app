# Auditoria de botões duplicados (2026-12-28)

Regra: uma ação primária por contexto; cartão clicável não repete botão
interno com a mesma ação; secundárias em menu ou estilo ghost; tabs
navegam, cartões executam — nunca os dois para o mesmo destino.

| Aba | Achado | Estado |
|---|---|---|
| Organizar | 4 cartões com título + botão interno da mesma ação ("Abrir…") | Corrigido: cartão inteiro é o botão |
| Organizar | Barra sticky compacta repete as 4 ações | Manter: é a mesma ação em contexto de scroll, não duplicação visível em simultâneo |
| Organizar (Só exceções) | "Rever lote ≥70%" + "Automatizar" lado a lado | Manter: ações distintas; Automatizar é a primária (verde), lote secundária |
| Início | "Ver movimentos" (hero) + onboarding "Ver movimentos" | Contextos distintos (onboarding só em arranque); rever quando onboarding sair |
| Movimentos | Ações de lote + ações rápidas por linha | Manter: lote vs linha são contextos distintos |
| Análise | "Ver movimentos" por insight/categoria | Manter: cada um filtra contexto diferente |
| Mais/Planeamento/Pessoas | Criar/editar por painel | Manter: uma primária por painel |
| Importar | Upload + quarentena | Manter: fluxo sequencial |

Próximos candidatos (sem urgência): menu "⋯" para secundárias em
OrganizationSuggestions/TriageQueues (listas longas de ações por grupo).
