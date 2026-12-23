# Design system e biblioteca de templates

Biblioteca reutilizável em `frontend/src/components/ui/`, mesmo para
templates ainda sem uso atual: usar daqui em vez de recriar markup.

## Tokens (`frontend/src/style.css`)

- Cores semânticas `--color-*` (claro/escuro, paletas de acento, AA).
- Espaçamento `--space-1..8`, tipografia `--font-size-xs..2xl`,
  raio `--radius-sm|md|lg|full`, sombra `--shadow-sm|md|lg`.
- Classes: `.btn-primary|secondary|danger|danger-outline|ghost|dark|icon`,
  `.input` (+`.input-error`), `.label`, `.card`, `.badge-*`,
  `.alert-error|success|warning|info`, `.empty-state`, `.skeleton`,
  `.modal-overlay|panel`, `.batch-toolbar|row`, `.data-table`.
- Alvos ≥44px, foco visível, `prefers-reduced-motion`, densidade e
  tamanho de texto das preferências de acessibilidade.

## Componentes (`components/ui/index.js`)

| Componente | Uso |
|---|---|
| `UiButton` | variant primary/secondary/danger/danger-outline/ghost/dark/icon, `loading` (spinner + `aria-busy`), `focus()` exposto |
| `UiInput` / `UiSelect` | label ou `aria-label`, hint, erro acessível (`aria-describedby`/`aria-invalid`), `v-model`, emite `change(valor, evento)`; o select preserva o tipo da opção (número continua número) |
| `UiCheckbox` | alvo ≥44px pelo label, estado `indeterminate`, texto no slot ou `aria-label` |
| `UiModal` | focus trap, Escape, scroll-lock, retorno do foco; `size` sm/md/lg/xl, `busy` (fechar/Escape bloqueados, `aria-busy`), slots `#header`/`#footer` |
| `UiCard`, `UiBadge` | contentor e etiquetas de estado |
| `UiMetricCard` | KPI: título, valor tabular, subtítulo com âmbito/período, tone |
| `UiSegmentedControl` | alternador vista/modo: `radiogroup` com roving tabindex, ←/→/Home/End selecionam |
| `UiAlert` | erro/sucesso/aviso/info com role certo, slot ou `message`, `autofocus` opcional |
| `UiEmptyState` / `UiLoadingState` / `UiErrorState` | estados vazio/loading/erro (+retry, `autofocus` no erro) |
| `UiDataTable` | tabela uniforme, slots `head-<key>` (substitui o `<th>`, ex. `SortableTh`)/`cell-<key>`/`#empty`, `caption`, `row-class`, `row-click`, `plain`/`framed` |
| `UiBatchToolbar` | selecionar todas/nenhuma/limiares + ações |
| `UiBatchList` | lista em lote completa com estados |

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
