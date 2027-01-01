# ADR 008 — Estrutura simples, poder escondido

## Decisão
Core diário curto (Início, Movimentos, Organizar, Análise, Mais), uma ação
primária visível por ecrã e progressive disclosure para o resto. Rotas, dados,
API e funcionalidades não são removidos; só exposição duplicada sai da vista
principal.

## Evidência
Auditoria 2026-12-29: 13 rotas, Importar duplicado em 4 sítios, Novo Movimento
em sidebar/cabeçalho/mobile, Perfis com 5 ações no cabeçalho e 55 usos de
estilo primary. Benchmark Gemini: Actual (core curto/More), Copilot/Monarch
(resumo primeiro), YNAB (revisão guiada); Firefly/Sure rejeitados como modelo
principal por peso contabilístico. Plano Gemini já estava parcialmente feito
(ação única Organizar, motion, axe, Bloquear/Ajuda na sidebar); não duplicar.

## Aplicado
- Mais: grupos Pessoas/Futuro/Dados e sistema fechados por defeito.
- Movimentos/Perfis: ações secundárias em `UiActionsMenu` reutilizável;
  primária única visível (Novo Movimento desktop vive na sidebar).
- Organizar: separadores com nomes simples Importar/Rever/Avançado.

## Não agora
Renomear fundir Análise+Planeamento+Património num hub novo e onboarding
3 passos ficam para PRs seguintes com redirects; risco de quebrar deep-links
sem ganho imediato proporcional.

## Fase 2
Início: um próximo passo prioritário, saldo e mês; saldo com pessoas recolhido. Análise: KPIs primeiro, auditoria/gráficos/tabelas/pessoas em detalhe fechado. Formulários secundários e campos opcionais do movimento em progressive disclosure, abrindo automaticamente quando há edição/valores.

## Fase 3 — core menos mas melhor (2026-12-30)
Navegação principal 4 itens (Início, Movimentos, Organizar, Avançado);
Análise sai da nav e vive em Avançado, lista única visível sem gavetas
fechadas nem Importar duplicado. Início abre no último mês com dados
(backend escolhe, mês explícito respeitado), mostra saldo das contas com
saldos expandidos, entradas/despesas reais/balanço do mês e movimentos
recentes. Sidebar colapsada nunca corta labels: Privacidade/Ajuda só
ícone com aria/title, PT/EN empilhados. Nada apagado; rotas intactas.
