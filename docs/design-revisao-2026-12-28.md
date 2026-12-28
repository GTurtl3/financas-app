# Revisão de design e estrutura — front-end (2026-12-28)

Base: main `d42b1ff`. Método: benchmark Gemini 2026-12-28 (11 apps;
Discovery Gate: referências adotadas Monarch/Actual/Material 3/WCAG 2.2,
clean-room), skill `ui_ux_interface_designer`, auditoria de código a
todas as vistas. Sem redesign radical: só melhorias com evidência.

## Estado encontrado (forte)
- 5 destinos, sidebar recolhível funcional, layout até 120rem, tokens
  semânticos claro/escuro/accent, foco visível, alvos ≥44px globais,
  `prefers-reduced-motion`, skip-link, modal com header/fechar fixo,
  sticky compacto sem sobreposição, gráficos com eixos AA.

## Achados por aba
| Aba | Achado | Ação |
|---|---|---|
| Início/Análise | Séries dos gráficos com hex fixo (não segue tema/accent) | PR1: tokens |
| Organizar | Foco de teclado pode ficar atrás da barra sticky (SC 2.4.11) | PR1: scroll-padding |
| Mais › secundárias | Sem breadcrumb; hierarquia invisível | PR1: PageHeader pai |
| Todas (modal) | Overlay com padding igual em mobile, altura desperdiçada | PR1: folha inferior |
| Objetivos/Investimentos/Créditos/Património/Relatórios | Botões crus fora do UiButton (155 crus vs 157 UiButton no total) | PR2: migrar |
| Pessoas/Planeamento | UiButton com classes que duplicam a variante | PR2: limpar |
| Movimentos | Tabela densa + cards mobile; sem virtualização | Adiar: medir a 60k primeiro |
| Estrutura | Vistas ≤450 linhas, composables por domínio, Ui* (16), rotas lazy por módulo | Manter |

## Rejeitado/deferido
- List-detail ultrawide e modo privacidade TV: sem evidência de uso;
  registar como candidato, não construir já.
- Virtualização: só com medição de performance real.
