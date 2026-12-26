# ADR 005 — Majors frontend: Tailwind 4, Vite 8, vue-router 5

- Data: 2026-12-26
- Estado: Aceite
- Âmbito: migração dedicada do PR Dependabot #117 (frontend)

## Contexto

O #117 agrupava seis majors (tailwindcss 3→4, vite 6→8,
@vitejs/plugin-vue 5→6, vue-router 4→5, lucide-vue-next 0.475→1.0,
vue patch) e estava bloqueado: Tailwind 4 muda config/CSS e Vite 8
troca esbuild/Rollup por Rolldown/Oxc. Bump cego era risco visual.

## Decisão

- Versões exatas do #117; única dependência nova é
  `@tailwindcss/postcss` (pacote oficial do Tailwind 4, substitui o
  plugin PostCSS antigo; `autoprefixer` removido, já incluído).
- Tema CSS-first: `tailwind.config.js` eliminado, tokens em
  `@theme inline` em `src/style.css`. Cores ligadas aos tripletos
  RGB runtime renomeados `--color-*` → `--rgb-*` (claro/escuro/
  accent continuam a trocar em runtime; opacidade via color-mix).
- Compatibilidade visual preservada: `shadow-sm`→`shadow-xs` e
  `rounded-sm`→`rounded-xs` (escala renomeada no v4), cor de borda
  por omissão reposta para o tom de linha (v4 usa currentColor),
  `.btn` registado como `@utility` para `@apply btn` continuar válido.
- vue-router 5 e lucide 1.0 sem alterações de código (API usada é
  estável); Vite 8 sem opções rollup/esbuild para migrar.

## Alternativas rejeitadas

- Ponte `@config "../tailwind.config.js"`: mantém config legado e
  adia a migração; o tema é pequeno e converte-se sem perda.
- `@tailwindcss/vite` em vez de PostCSS: troca maior no pipeline
  (Vitest também usa a config) sem ganho necessário agora.

## Consequências

- Browsers alvo do Tailwind 4: Safari 16.4+, Chrome 111+,
  Firefox 128+ (color-mix/@property/@layer). Aceite para app local.
- Build mais rápido (Rolldown); CSS gerado ligeiramente maior.
- Verificação: Vitest 31/31, build verde, cobertura de classes dos
  templates igual à baseline v3 (595 classes, zero em falta).
  Screenshot em browser real e teste no Docker do David pendentes.

## Segurança/privacidade

- Sem endpoints, schema ou dados novos. Dependências só de
  build/frontend; `lucide-vue-next` está deprecated a favor de
  `@lucide/vue` — troca fica para PR próprio, fora deste âmbito.
