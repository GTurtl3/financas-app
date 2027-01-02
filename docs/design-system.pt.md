# Design system e biblioteca de templates

Biblioteca reutilizável em `frontend/src/components/ui/`, mesmo para
templates ainda sem uso atual: usar daqui em vez de recriar markup.

## Tokens (`frontend/src/style.css`)

- Tripletos de cor semânticos `--rgb-*` mapeados para `--color-*` no `@theme` do Tailwind v4 (claro/escuro, paletas de acento, AA).
- Espaçamento `--space-1..8`, tipografia `--font-size-xs..2xl`,
  raio `--radius-sm|md|lg|full`, sombra `--shadow-sm|md|lg`.
- Classes: `.btn-primary|secondary|danger|danger-outline|ghost|dark|icon`,
  `.input` (+`.input-error`), `.label`, `.card`, `.badge-*`,
  `.alert-error|success|warning|info`, `.empty-state`, `.skeleton`,
  `.modal-overlay|panel`, `.batch-toolbar|row`, `.data-table`.
- Alvos ≥44px, foco visível, `prefers-reduced-motion`, densidade e
  tamanho de texto das preferências de acessibilidade.
- Organizar: 1 ação principal encadeia o pipeline; ferramentas internas em `Avançado` (details), sem cartões do pipeline nem botões duplicados.
- Motion premium (luxo silencioso): tokens `--motion-instant|fast|base|slow|number`,
  `--ease-enter|standard|exit`, `--motion-shift-sm|md` em `style.css`.
  Animar só `transform`/`opacity` (60fps, sem reflow); proibido animar
  width/height/top/left. `.rise-in` para entrada de vistas/cards,
  microinteração `scale(0.98)` no `:active` dos botões.
  `prefers-reduced-motion`/`data-motion=reduced` anulam durações.

## Componentes (`components/ui/index.js`)

| Componente | Uso |
|---|---|
| `UiButton` | variant primary/secondary/danger/danger-outline/ghost/dark/icon, `loading` (spinner + `aria-busy`), `focus()` exposto |
| `UiInput` / `UiSelect` | label ou `aria-label`, hint, erro acessível (`aria-describedby`/`aria-invalid`), `v-model`, emite `change(valor, evento)`; o select preserva o tipo da opção (número continua número) |
| `UiCheckbox` | alvo ≥44px pelo label, estado `indeterminate`, texto no slot ou `aria-label` |
| `UiModal` | focus trap, Escape, scroll-lock, retorno do foco; `size` sm/md/lg/2xl/xl, `busy` (fechar/Escape bloqueados, `aria-busy`), slots `#header`/`#footer` |
| `UiConfirmModal` + `confirmDialog`/`confirmDanger` (`services/confirmDialog.js`) | confirmação promise-based que substitui `window.confirm` (host único em `App.vue`, fila de pedidos); `role=alertdialog` rotulado/descrito, focus trap, Escape/clique fora = cancelar, retorno do foco; destrutivo (`confirmDanger`) com botão danger e foco inicial em Cancelar |
| `UiCard`, `UiBadge` | contentor e etiquetas de estado |
| `UiMetricCard` | KPI: título, valor tabular, subtítulo com âmbito/período, tone, `padded`/`title-class`/`value-class` opcionais p/ migrar cartões sem mudar o aspeto |
| `UiSegmentedControl` | alternador vista/modo: `radiogroup` com roving tabindex, ←/→/Home/End selecionam |
| `UiAlert` | erro/sucesso/aviso/info com role certo, slot ou `message`, `autofocus` opcional |
| `UiEmptyState` / `UiLoadingState` / `UiErrorState` | estados vazio/loading/erro (+retry, `autofocus` no erro) |
| `UiDataTable` | tabela uniforme, slots `head-<key>` (substitui o `<th>`, ex. `SortableTh`)/`cell-<key>`/`#empty`, `caption`, `row-class`, `row-click`, `plain`/`framed` |
| `UiBatchToolbar` | selecionar todas/nenhuma/limiares + ações |
| `UiBatchList` | lista em lote completa com estados |
| `UiProgressBar` | progresso 0-100 só com `transform: scaleX()` + aria; nunca width |
| `useAnimatedNumber` (composable) | KPI animado rAF/ease-out, salta ao final com reduced-motion; só 2-3 KPIs, nunca células/listas |

## Template de lote (tabelas/listas, todo o site)

1. Seleção: `useBatchSelection(() => items, keyFn)` —
   `toggle`, `selectAll`, `selectNone`, `selectWhere(predicado)`,
   `selectedItems`, `selectedCount`, `clear`.
2. Barra: `UiBatchToolbar` com `total`, `selected-count`, `busy` e
   `thresholds` adaptáveis (`[{value,label,count}]`, ex. ≥80/85/95%),
   ações da lista no slot por defeito.
3. Linhas: `UiBatchList` (checkbox + slot `#item`/`#row-actions`) ou
   tabela própria com checkbox por linha, como no backlog.
4. Regras: contagem do botão = itens realmente tratados; confirmação
   antes de apagar/aplicar; falhas parciais ficam selecionadas e
   reportadas; sucesso limpa a seleção; desfazer quando existir.

Exemplos aplicados: possíveis duplicados (limiares de confiança,
apagar ou manter os dois em lote) e Categorizar Backlog por Entidade
(selecionar grupos, categoria do lote ou nova categoria criada,
criar entidade/regra em lote).

## Estado da migração (PR6A, 23 dez)

Movimentos, Análise e Início (views + subcomponentes) usam só Ui*:
zero `<table>`/`<button>`/`<input>`/`<select>` crus nesse âmbito
(antes: 7/66/28/24), subcomponentes abaixo de 300 linhas e teste
`pr6aDesignSystemViews` a guardar as contagens. O Início vazio mostra
onboarding leve de 3 passos (importar extrato → ligar transferências →
organizar os 10 maiores grupos), ignorável e sem bloquear a navegação.
Aspeto base, temas e painel de acessibilidade inalterados.

## Estado da migração (PR6B, 23 dez)

Planeamento e Pessoas/Dívidas (views + subcomponentes) também usam só
Ui*: zero `<table>`/`<button>`/`<input>`/`<select>` crus nesse âmbito
(antes: 3/78/29/17; depois: 185 usos Ui*), subcomponentes abaixo de
300 linhas (painéis de recorrentes/faturas e resumo/movimentos/
dívidas do perfil extraídos) e teste `pr6bDesignSystemViews` a
guardar as contagens. Modais de Pessoas em `UiModal`, as três tabelas
em `UiDataTable` com cabeçalhos ordenáveis e caption, métricas da
previsão/perfil em `UiMetricCard` com subtítulo de âmbito e seleção
em lote (`useBatchSelection`) nas sugestões de acertos e na
associação de movimentos. Aspeto base, temas e PT-PT/EN inalterados.

## Testes frontend (Vitest)

`npm run test:frontend` (raiz) ou `npm test --prefix frontend` corre
Vitest + Vue Test Utils + jsdom (só dev, versões pinadas exatas, sem
addons nativos) sobre `frontend/tests/`: componentes Ui* (variantes,
label/erro acessíveis, teclado do segmentado, modal busy/Escape,
tabela), seleção em lote (`useBatchSelection`,
`UiBatchToolbar`/`UiBatchList`, sugestões de acertos) e
formatação PT-PT/EN + rótulos/âmbitos de métricas. O CI preparado em
`packaging/ci/ci.yml` corre-os (`npm ci && npm test && npm run build`
em `frontend/`); o `.github/workflows/ci.yml` ativo só os ganha
quando o dono mover o ficheiro preparado para cima dele (a
integração não tem permissão de workflows).

## Templates futuros (documentados, usar quando surgirem)

- Formulário em modal: `UiModal` + `UiInput`/`UiSelect` + footer
  Cancelar/Guardar (`UiButton` primary com `loading`).
- Página de lista: `PageHeader` + pesquisa/ordenação
  (`useListControls`/`ListControls`) + `UiBatchList`/`UiDataTable` +
  estados vazio/erro/loading.
- Detalhe com ações destrutivas: `UiCard` + `UiAlert` warning +
  confirmação + `btn-danger`, nunca apagar sem confirmação/undo.
- Dashboard: cartões `UiCard` com número rotulado (período/definição)
  e `UiBadge` de estado; sem bomba de informação.
