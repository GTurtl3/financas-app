# Design system e biblioteca de templates

Biblioteca reutilizável em `frontend/src/components/ui/`, mesmo para
templates ainda sem uso atual: usar daqui em vez de recriar markup.

## Tokens (`frontend/src/style.css`)

- Cores semânticas `--color-*` (claro/escuro, paletas de acento, AA).
- Espaçamento `--space-1..8`, tipografia `--font-size-xs..2xl`,
  raio `--radius-sm|md|lg|full`, sombra `--shadow-sm|md|lg`.
- Classes: `.btn-primary|secondary|danger|danger-outline|ghost|icon`,
  `.input` (+`.input-error`), `.label`, `.card`, `.badge-*`,
  `.alert-error|success|warning|info`, `.empty-state`, `.skeleton`,
  `.modal-overlay|panel`, `.batch-toolbar|row`, `.data-table`.
- Alvos ≥44px, foco visível, `prefers-reduced-motion`, densidade e
  tamanho de texto das preferências de acessibilidade.

## Componentes (`components/ui/index.js`)

| Componente | Uso |
|---|---|
| `UiButton` | variant primary/secondary/danger/ghost, `loading` |
| `UiInput` / `UiSelect` | label, hint, erro acessível, `v-model` |
| `UiModal` | focus trap, Escape, scroll-lock, slot footer |
| `UiCard`, `UiBadge` | contentor e etiquetas de estado |
| `UiAlert` | erro/sucesso/aviso/info com role certo |
| `UiEmptyState` / `UiLoadingState` / `UiErrorState` | estados vazio/loading/erro (+retry) |
| `UiDataTable` | tabela uniforme, slots `head-<key>`/`cell-<key>` |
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
