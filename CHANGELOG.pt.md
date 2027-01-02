# Registo de alterações

Alterações relevantes da FinançasApp. As versões seguem as releases do GitHub.

## Por lançar

- Contraste de acessibilidade: auditoria WCAG AA computada dos design tokens (claro/escuro x 5 cores principais; a corrida axe em browser real continua pendente — sem browser headless utilizável no ambiente de build). Corrigidos os pares que falhavam: texto `faint` claro sobre superfícies elevadas (3,86:1 -> 4,66:1), `muted`/`faint` escuro sobre `surface-3` (4,04:1 -> 4,80:1), o anel de foco na sidebar escura passa a usar `sidebar-ink` (roxo/rosa estavam a 2,51:1/2,96:1, agora >=16:1) e o ícone de selecionados da barra de lote usa `text-primary` em vez do `primary-bright` só para fundos escuros (~1,9:1 num cartão claro). Novo teste `token-contrast` assere todos os pares principais (texto, badges, botões sólidos, selecionado/desativado, sidebar, placeholder, foco, bordas de input, progresso, séries de gráfico) para os tokens não regredirem em silêncio. Sem funções, dependências ou dados alterados.

- As confirmações passam a usar o design system em vez do diálogo do browser: os 55 sítios com `window.confirm` passam por `UiConfirmModal`/`confirmDialog` (promise-based, com fila, `role=alertdialog`, focus trap, Escape/clique fora cancela, foco devolvido a quem abriu; ações destrutivas têm botão danger e foco inicial em Cancelar, para um Enter acidental nunca as executar). Mesmas mensagens, mesma semântica de cancelar = não fazer nada, gates PIN/step-up inalterados. Sem funções, dependências ou dados alterados.

- Evidência de release: o smoke Docker do template CI preparado (`packaging/ci/ci.yml`) passa a pedir também `/` e a verificar o shell SPA compilado, não só `/api/health` (os gates de auditoria de dependências backend e frontend já estavam no template e passam a estar assertados por testes). Sem mudança de comportamento, dependência ou dados.

- Defeitos UI de screenshot: a sidebar desktop passa a fazer scroll interno na navegação, por isso o rodapé (PT/EN, Privacidade, Bloquear, Ajuda) nunca fica cortado em alturas curtas, os nomes truncam com tooltip do nome completo e o conteúdo principal reserva uma calha direita em desktop para o botão flutuante de acessibilidade nunca cobrir conteúdo. Organizar mantém uma só ação primária («Organizar automaticamente»; rever lote seguro e aceitar sugestões de grupos passam a secundárias), a estimativa guiada colapsa limiares que pedem as mesmas decisões (ex.: 90% e 100%) e rotula o impacto bruto (entradas+saídas em valor absoluto, todos os anos, só fila restante) com movimentos cobertos/restantes, categorias recomendadas vazias colapsam numa linha descobrível e «selecionar todos os filtrados» em Movimentos passa a ação ghost discreta cujas ações em lote (ou qualquer seleção acima de 200) pedem confirmação explícita com ação, contagem e âmbito antes de aplicar. Sem funções nem dados removidos.

- Privacidade passa a máscara real, não blur: com a Privacidade ligada, os montantes renderizam •••• de largura fixa a partir dos formatadores partilhados e descrições, nomes de pessoas/contas/categorias, valores/tooltips/ticks do eixo Y de gráficos e segredos mostrados uma vez (código de emparelhamento, recovery key, token API) também ficam mascarados — o valor real não está no DOM, em tooltips nem na árvore de acessibilidade. Campos editáveis mantêm o valor enquanto os editas. Os controlos de PIN em Sistema ficam desativados enquanto o estado do PIN é desconhecido e o campo do código de emparelhamento passa a password. A Privacidade continua a não bloquear a sessão (isso é o PIN).

- TypeScript fase 2 (ADR 009): composables `useAnimatedNumber`, `useRecentChoices` e `usePrivacyMode` convertidos com tipos strict. Sem mudança de comportamento, dependência runtime ou backend.

- Organizar → Rever mais simples: métricas técnicas e backtest local escondidos numa secção fechada "Detalhe técnico", só carregam ao abrir; filas avançadas de triagem e modais só montam ao abrir. Sem funções nem dados removidos.

- Segurança: `POST /automation/apply` com `apply_all` passa a ter piso de confiança de 80% imposto pelo servidor; baixar exige confirmação manual explícita com o total esperado (seleção revista, step-up, desfazer). Itens escolhidos à mão não mudam.

- TypeScript fase 1 (ADR 009): dev-only exatos `typescript` 6.0.3 + `vue-tsc` 3.4.5 (o TypeScript 7.1.2 ainda não corre o vue-tsc), `tsconfig` strict mínimo com `allowJs`, `npm run typecheck` e utils puros `queryState`/`asyncTab` convertidos. Sem dependência runtime, backend ou mudança de comportamento.

- Segurança: política de automação imposta no servidor — flag do cliente já não levanta o teto de 500 € por comerciante e movimentos bloqueados ficam intocados (categoria, pessoa e tags) em lotes de sugestões.

- Core mais simples: navegação com 4 itens (Início, Movimentos, Organizar, Avançado; Análise passa para Avançado, lista única visível, sem Importar duplicado), Início abre no último mês com dados com saldos por conta expandidos e movimentos recentes, e a sidebar colapsada nunca corta labels Privacidade/Ajuda/PT-EN. Sem rotas, dados ou funções removidos.

- Segurança: dependências das ferramentas mobile `tar` (baixa, GHSA-h4px-73qx-fmc4) e `minimatch` (moderada, GHSA-p9q2-3w37-w9wr) atualizadas para versões patch corrigidas via overrides. Sem alterações ao código da app.

- Análise e Organizar/Sistema descarregam menos: o Chart.js regista só o que os gráficos usam e cada secção de Organizar/Sistema é carregada quando é aberta (com estado de carregamento e opção de recarregar se falhar). Sem alterações a funções nem dados.

- Correções de segurança de release: tokens API `read` deixam de expor nomes de pessoas/contas e subidas de preço individuais, âmbito `write` documentado como leitura completa, segredos runtime fora de `data/` bloqueados por `.gitignore`/gate de packaging e contrato de idempotência alinhado com as operações sensíveis que a honram.

- Correções de release: tabs Organizar navegáveis por teclado com painéis, Privacidade visível na sidebar em tema claro, Movimentos renderiza um só layout sem DOM móvel/desktop duplicado, PT deixa de enviar chunk dicionário identidade e gráficos respeitam reduced motion/accent.

- Estrutura simples fase 2: Início mostra um próximo passo mais saldo/mês, Análise mostra KPIs de resumo antes do detalhe recolhido e formulários secundários/campos opcionais usam progressive disclosure. Sem remover funções nem dados.

- Estrutura mais simples: grupos de Mais fechados por defeito, Movimentos/Perfis com uma ação primária visível e secundárias em menu reutilizável, separadores Organizar Importar/Rever/Avançado. Sem remover rotas, dados ou funções (ADR 008).

- Caminho guiado para 100%: grupos de exceção ordenados mostram decisões restantes, impacto top 5/10, decisões estimadas para 80/90/100%, progresso cumulativo por grupo, atalhos navegar/aplicar/saltar/desfazer, entrada para lote seguro, preview de grupos semelhantes com confirmação atómica e undo, e segunda vaga de categorias recomendadas após decisões. Nada é inventado nem aplicado sem verificação.

- Estado vazio em Organizar: Categorias recomendadas passa a dizer claramente quando não há nenhuma por verificar (confirmadas/rejeitadas não voltam; limiares inalterados) e as secções Avançado continuam fechadas por defeito.

- Categorias recomendadas: Organizar pode inventar nomes de categorias em falta (PT/EN) a partir de grupos/entidades/recorrentes sem categoria, com motivo, impacto em movimentos/€ e categorias semelhantes existentes. Só preview — nada é criado nem aplicado até o utilizador verificar, renomear ou escolher uma semelhante; a confirmação pode aplicar o lote do preview e desfazer repõe tudo.

- Reconhecimento entidades/pessoas/recorrentes: formas jurídicas fora das chaves, subcomerciante de canal, aliases de entidade ligados às sugestões, variantes truncadas e recorrentes com regularidade de cadência, faixa de montante, próxima data, categoria maioritária e direção de entrada.

- O reconhecimento de pessoas usa palavras inteiras ("ANA" deixa de casar com "BANANA") e abstém-se quando duas pessoas empatam. Os recorrentes passam a incluir débitos diretos de valor variável (luz, água): 4+ cobranças mensais/trimestrais, comerciante identificado, abaixo de 500 €, com o intervalo visível; só são criados com confirmação, com anular.

- Cobertura perto de 100%: histórico consistente por pessoa e variantes de comerciante sugerem em revisão (nunca auto-aplicam), padrões determinísticos de reembolso/pensão/honorários, texto de transferência já não sobrescreve salário/entidade conhecida/histórico, marca funciona com pessoa/tag MB Way, ML local aprende também com peso baixo de auto/importação e escolhe a melhor categoria compatível com o sinal, opacos agrupam pela entidade Multibanco, exceções só sugerem com maioria concordante e descrições-amostra, e regras suspeitas de Transferências entre Pessoas (salário/seguro/empresa) têm preview com pausa confirmada reversível.

- Organizar simplificado: triagem detalhada/enriquecimento/sugestões passam para secção Avançado fechada (sem filas duplicadas sob a ação única); âmbitos dos contadores rotulados e reconciliados (badge = quarentena + sem categoria despesas/entradas todos os anos; triagem avançada pode excedê-lo com transferências/duplicados categorizados; contagens de categorias na Análise são despesas no período/modo selecionado; impacto bruto e impacto de pares definidos).

- Privacidade/Bloquear/Ajuda desktop passam para o rodapé da sidebar: nenhuma barra global flutuante/sticky tapa ações da página (ex.: Associar Movimentos) ao fazer scroll. A limpeza de perfis também apanha perfis de código longo numérico/alfanumérico.

- A limpeza de perfis passa a apanhar também entidades existentes de abreviatura bancária (Dep/Lev/Cpr e código curto + referência numérica, incluindo perfis com 0 movimentos) no preview seguro; só candidatos sem movimentos são pré-selecionados, dívidas/acertos continuam bloqueados e a remoção mantém-se reversível.

- Correção de sobreposição Perfis/cabeçalho: ações sticky desktop assentam numa barra opaca e o título compacto surge só depois do cabeçalho da página, sem flutuar sobre títulos/separadores; perfil selecionado inválido/apagado limpa detalhe antigo e erro, linhas de perfil mostram sempre a contagem de movimentos associados (palavras-chave só quando diferentes do nome) e saldos zero surgem como travessão.

- Correções UI da auditoria em browser: o blur de privacidade cobre montantes de movimentos/perfis/contas e subtítulos de métricas (rotulado só visual), o cabeçalho móvel mantém título/bloquear/adicionar no ecrã a 320px, filtros/tabela de Movimentos cabem a 1432px, o cabeçalho de Perfis faz wrap com seleção visível, Organizar carrega 30 grupos de exceção de cada vez com ordenação honesta (mais movimentos, € desempata), sem categoria pré-selecionada sem confiança, falhas parciais de painéis já não escondem exceções, estados de erro oferecem sempre tentar outra vez, separadores de Organizar/Planeamento usam semântica de tabs e Voltar repõe subseparadores, o formulário de novo movimento nunca assume conta inativa/dinheiro, o estado PIN em Sistema mostra carregamento em vez de um falso «sem PIN», enums de contas são rótulos humanos, categorias duplicadas normalizadas são rejeitadas e a aprendizagem de regras nunca sobrescreve categoria diferente existente.

- Correções P1 da auditoria completa: o restauro só aceita os corpos canónicos exatos dos triggers (colunas/subqueries/instruções extra rejeitadas), canais de pagamento sem subcomerciante deixam de auto-categorizar por histórico nos dois motores, regras auto-pausadas param mesmo de aplicar e palavras-chave genéricas/curtas são rejeitadas, e o preview da descoberta de empresa (o passo que envia para fora) passa a exigir o mesmo step-up PIN do confirm.

- Gate de acessibilidade: axe-core 4.14.1 (só dev, versão exata) passa a verificar em CI as cinco páginas principais (Início, Movimentos, Organizar, Análise, Mais) contra violações críticas/sérias WCAG 2.x A/AA com dados sintéticos; o jsdom não mede color-contrast, que continua coberto pelos testes de contraste próprios e por verificação em browser real. IDs das secções de Mais deixam de ter espaços, para o aria-labelledby resolver.

- Exports CSV não encriptados (Relatórios e anual de Insights) passam a exigir sessão reautenticada/PIN (PIN_NOT_SET sem PIN, como backup/kit/export em claro do Cofre), com o requisito dito antes do clique. Novo botão global Privacidade (telemóvel + desktop) desfoca montantes e gráficos, guarda só a preferência ligada/desligada neste dispositivo e reverte num clique.

- Formulário de movimento: Sentido só aparece em Transferência/Acerto Dívida (Despesa/Entrada/Reembolso já fixam o sinal), perfil pesquisável com no máximo 51 opções renderizadas sem perder o selecionado e data no idioma da app. Movimentos explica, com fórmula ao cêntimo, porque o balanço de todo o histórico sem transferências difere do saldo atual (saldo inicial, transferências excluídas e ajuste do extrato; summary da API ganha `balance_context`).

- Estado de navegação no URL (Análise, Movimentos, Planeamento e estrutura de Organizar), breadcrumbs Mais em Perfis/Planeamento/Sistema, Organizar abre na categorização quando há fila e chips acionáveis; mês vazio no Início com CTA real de importação.

- Passagem checklist de segurança: PIN/emparelhamento limitados a 5 falhas por 15 min (429 + Retry-After, sucessos não contam), CSP explícita (scripts só same-origin) + no-referrer, redação de logs (IBANs/tokens/referências longas), sessão revalidada ao restaurar do bfcache (botão Voltar).
- Formulário Novo/Editar movimento: obrigatórios marcados (*, aria-required), erros por campo com aria-invalid/describedby e foco no primeiro inválido, confirmação de draft por guardar em Escape/Cancelar/fechar; painel de acessibilidade limitado ao viewport visível (safe-area); loading inicial sem zeros/estados vazios transitórios.

- Guardas responsive: sem overflow horizontal da página, botões fazem wrap em vez de ficarem cortados, coluna de ações das tabelas sempre visível (sticky), nomes longos encurtam com tooltip; “Sem Categoria” na Análise abre movimentos sem categoria; limpar filtros repõe também a ordenação; limpeza de perfis só pré-seleciona perfis com zero movimentos associados.
- Canais de pagamento sem subcomerciante (ex.: PayPal Europe) deixam de poder ser categorizados como grupo inteiro ou virar regra/perfil; só clusters de montante exato repetido (3+, tipo subscrição) são decidíveis um a um. Pessoas & Entidades ganha limpeza reversível de perfis lixo com preview/desfazer (movimentos/categorias intactos, dívidas bloqueiam remoção).

- A deteção de perfis deixa de sugerir canais de pagamento/rótulos bancários genéricos (COB REC, compras estrangeiras/cartão/MBW/TPA, códigos de débito direto, referências numéricas): reutiliza a extração do motor, fica o subcomerciante real e funde variantes truncadas do mesmo nome num só candidato.

- Título de página compacto sticky no desktop: quando o título sai de vista ao fazer scroll, fica visível como chip pequeno na mesma linha flutuante de Bloquear/Ajuda (sem faixa de fundo, sem altura extra); no telemóvel o título já fica na barra superior.

- Organizar simplificado para uma ação principal: "Organizar automaticamente" encadeia regras/entidades, motor calibrado e preview do lote ≥70% (confirmação de lote grande continua primeiro, preview vazio nunca abre); os quatro cartões do pipeline e os botões duplicados motor/lote saíram, ferramentas internas vivem em Avançado.

- Fundação de motion premium: tokens de movimento centralizados (durações/easings/deslocamentos), animações só com transform/opacity, microinteração ao premir botões, `UiProgressBar` (scaleX) e `useAnimatedNumber` para KPIs principais, tudo a respeitar prefers-reduced-motion; Organizar passa a mostrar barra de progresso animada de movimentos categorizados. Sem dependências novas.

- Bloquear/Ajuda no desktop flutuam só como botões sólidos, sem faixa de fundo a tapar o conteúdo que passa por baixo.

- Categorização: o histórico passa a generalizar entre lojas da mesma marca, só para revisão (confiança 75, nunca auto-aplica): exige 2+ lojas conhecidas, 3+ exemplos e categoria única; abstém-se em palavras genéricas, apelidos comuns, agregadores de pagamento, transferências, levantamentos e montantes a partir de 500 €.

- Botão de acessibilidade compacto: só o símbolo em repouso, o nome expande em hover ou foco por teclado; a margem inferior da página passa a libertar o botão e a barra inferior também entre 640 e 1023px e em equipamentos com safe area.

- Categorização com impacto real: capital/cheques bancários separados da % de despesas operacionais (% bruta mantida na API), progresso de movimentos categorizados com faltas para 80%, grupos gigantes/capital guiados com categoria sugerida (utilizador confirma), lote assistido inclui histórico consistente 60-69 só em preview e ordena grupos por movimentos, export de aprendizagem anonimizado com preview (grupos/tokens com hash, só agregados, step-up).

- Performance a 60k movimentos (mesmos resultados, hash idêntico de overview/sugestões/dashboard no benchmark sintético): sugestões de organização ~4,0-8,7s -> ~0,9-1,5s (léxico PT indexado pelo primeiro token em vez de ~250 verificações de substring por movimento, saída antecipada exata no matcher de regras, descrição normalizada uma vez por movimento, merchant key reutilizada na deteção de duplicados/recorrentes) e overview de estatísticas ~0,7-2,7s -> ~0,55-0,83s (expressões SQL de efeito especializadas por modo calculadas uma vez por linha em subconsultas internas, sem tabela temporária de excluídos quando vazia, anos disponíveis via skip-scan recursivo no índice de data, via rápida de moeda). Sem dependências novas, sem alteração de schema.

- Segunda passagem segurança/UI (frontend): web ignora apiBase guardado (só mesma origem; shell nativa mantém), downloads CSV via fetch autenticado/blob, contraste WCAG e aria-label, segredos limpos no painel de tokens, loading inicial, i18n numa passagem, componentes mortos SummaryStatCard/EmptyState removidos.

- Unificar contas como perfis: contas semelhantes com escolha de principal, preview multi-fonte (saldos/movimentos/regras), merge transacional e undo único, visível nas Sugestões de organização.

- Benchmark cold-start (sintético PT, sem regras/histórico, capital/transferências excluídos): 79,4% dos movimentos e 88,3% dos € automáticos a >=92, +11,1% assistidos a 75, 0 erradas. Uber/Bolt/Worten/IKEA/renda promovidos a léxico inequívoco.

- Auditoria de segurança: confirmar descoberta de empresa exige mesmo sessão reautenticada (step-up), fetch externo recusa redirecionamentos (SSRF) e lê em stream com teto 200k, cache expira em 30 dias, preview limitado a 20/min. Painel Ajuda via Teleport (já não fica cortado pela barra sticky).

- Descoberta online opt-in de empresas (Pessoas & Entidades): consentimento por consulta, envia só nome normalizado para Wikidata (CC0) ou NIPC para o VIES da UE (gratuito, sem chave), nunca pessoas/valores/datas/contas, preview com categoria sugerida, confirmar cria regra local, cache local. Léxico: AT/Autoridade Tributária -> Impostos determinístico (92).

- Cobertura da automação: o ML local passa a treinar também em movimentos categorizados por regras explícitas/decisões de grupo/sugestões aceites (peso 0,5; bloqueados/manuais peso 1, teto 84 intacto) para o histórico categorizado em lote não deixar o ML cego; pistas de transferência interna incluem PayPal/Curve/Wise/Bunq/N26/Monese/Skrill/Neteller e o modal explica que pares precisam de 2 contas importadas.

- Correção (prioridades UI): Bloquear/Ajuda sempre visíveis em barra superior sticky, botão de acessibilidade só ícone abaixo de 2xl para não tapar conteúdo, barra sticky de Limpeza & Automação já não pisca (altura reservada + sentinela com histerese), seletor de mês do Início localizado PT/EN com explicação de mês vazio e cartões lado a lado em xl, métrica "por confirmar" rotulada como entradas+saídas sem categoria em valor absoluto de todos os anos, quarentena com ignorar recomendados num clique com desfazer e botões de lote com zero escondidos.

- Revisão de design (front-end): vistas secundárias (Objetivos/Investimentos/Créditos/Património/Relatórios) passam a usar as variantes partilhadas do UiButton em vez de classes de botão feitas à mão; classes redundantes que duplicavam a variante removidas em Pessoas.

- Revisão de design (front-end): breadcrumbs (Mais › página) nas áreas secundárias via PageHeader partilhado, cores das séries dos gráficos passam a ler tokens do design system (sensíveis ao tema, sem hex fixo), scroll-padding no conteúdo para o foco de teclado nunca ficar escondido atrás da barra sticky compacta (WCAG 2.2 SC 2.4.11) e modais em folha inferior com mais altura em ecrãs pequenos.

- Perfis: unificar duplicados semelhantes de uma vez — escolher o principal, preview de movimentos/dívidas/aliases/regras, merge multi-fonte transacional (aliases incluídos) com um só Desfazer.

- UI: cartões de ação de Organizar passam a ser clicáveis por inteiro, sem botão interno repetido (uma ação primária por contexto); auditoria de botões duplicados em todas as abas em `docs/ui-botoes-auditoria.md`.

- Categorias/guardrails: categorias reais em falta adicionadas de forma idempotente (Educação e Formação, Alimentação e Supermercado, Trabalho e Negócio, Viagens, Animais; Saúde já existia; seed 23) com mapeamento no léxico PT (ISLA/universidade -> educação, supermercado/padaria -> alimentação, veterinário -> animais, companhias aéreas/hotéis -> viagens); no lote o léxico (92) vence o ML para ISLA/supermercado nunca caírem em Compras genérico, e sufixos de empresa (LDA/SA/...) ou nome único tipo self nunca entram como Transferências entre Pessoas.

- Correção: o preview do lote ≥70% já não promete o que a aplicação recusa — candidatos ML/grupo filtrados por tipo de categoria vs sinal do movimento (reembolso positivo nunca recebe categoria de despesa), canais sem sub-comerciante (PAYPAL EUROPE) nunca entram como Transferências entre Pessoas, grupos de sinais mistos separados por sinal no preview e confirmação atómica com erro resumido "nada foi alterado" em vez de falha parcial.

- Correção: cartões expandidos de Limpeza & Automação também eram sticky e sobrepunham o conteúdo ao deslizar; só a barra compacta é sticky e "Expandir cartões" volta ao topo. Nova revisão em lote segura de sugestões ML/grupo >=70% (`POST /api/v1/automation/batch-review`): preview agrupado com desmarcação por grupo, nada aplicado sem confirmação explícita, servidor recalcula candidatos (cliente só exclui grupos), valores grandes (>=500 EUR), bloqueados, ambíguos e TRF inseguro ficam fora, lote aplicado tem Desfazer. Aplicar backlog em lote é agora UM pedido transacional (`POST /api/v1/automation/groups-bulk`, tudo ou nada, erro resumido) em vez de um pedido por grupo a bater no rate limit da app (HTTP 429) com falhas parciais.

- Cobertura do backlog: OUTROS decomposto (sub-comerciante de canais PAYPAL *NETFLIX -> NETFLIX, siglas conhecidas BP/CP/BK, tokens colados a dígitos, opacos divididos por tipo com flags decidable/channel), léxico PT expandido com comerciantes óbvios e match mais longo a vencer (NOS CINEMAS é lazer, não telecom), faixas claras de sugestão (>=80% aceita em lote, 70-79% seleciona para rever). Quatro categorias reais BOTH entram uma vez em BDs existentes sem renomear (Transferências entre Pessoas, Reembolsos e Partilhas, Poupança e Investimento, Crédito e Dívidas; seed passa a 18) e TRF/MB Way entre pessoas sugere Transferências entre Pessoas, nunca Impostos. Header/fechar do modal sempre visível (só o corpo faz scroll, em todo o design system) e sidebar fixa enquanto o conteúdo faz scroll.

- Correção: o painel de exceções refresca antes do banner de sucesso (contagens eram pré-execução, ex.: 813 vs 812 grupos), desfazer limpa o painel de resultado stale e o motor devolve `remaining_uncategorized` pós-execução; movimentos sem sugestão contam à parte dos abaixo do limiar. Cobertura: histórico forte (>=5, partilha >=90%) chega a 96 e compras de comerciante de 100-500 EUR auto-aplicam, salário explícito e manutenção de conta classificam deterministicamente, e texto de transferência/MB Way nunca auto-classifica como despesa sem regra explícita do utilizador.
- Correção: o motor calibrado já não aplica zero com histórico consistente (Laplace 3/3=80 ficava sempre abaixo do limiar 90; histórico consistente chega agora até 94), levantamentos alinham com o limiar 92, variantes de imposto do selo classificam como taxas bancárias, e cada execução mostra painel persistente com aplicados/elegíveis/exceções em vez de só um toast.
- Correção: eixos/datas/legenda dos gráficos ilegíveis em dark — tokenColor lia `--color-*` (já `rgb(...)`) e embrulhava outra vez, gerando cores inválidas; passa a ler os tripletos `--rgb-*` e os defaults do Chart.js usam ink-2 (WCAG AA) em ticks/legenda/tooltip.
- Correção: os quatro cartões de ação de Limpeza & Automação (regras explícitas, backlog por grupos, transferências internas, deteção de perfis) passam para o início da tab, antes das listas de exceções/triagem/sugestões, mantendo a barra sticky compacta ao deslizar.
- Refactor (ADR 006, rascunho red-zone): helpers cripto de PIN/segredo da instância/bootstrap extraídos verbatim de `localAuth.js` (602→552 linhas) para `auth/cryptoHelpers.js`; zero mudança de comportamento, API pública re-exportada igual. A closure de sessões não foi tocada.
- Refactor (ADR 006, rascunho red-zone): caminhos do Cofre + helpers de IO atómico extraídos verbatim de `vaultService.js` (585→527 linhas) para `services/vault/io.js`; zero mudança de comportamento, API pública igual. O estado desbloqueado/DEK não foi tocado.
- Refactor (ADR 006): helpers legados de colunas/seed `ensure*` extraídos de `database.js` (491→344 linhas) para `db/ensureColumns.js`; zero mudança de comportamento (mesmo SQL, condições e ordem de chamadas). `database.js` fica abaixo de 450 linhas.
- Refactor (ADR 006): validação de payloads de movimento (criar/atualizar, relações, ligação manual) extraída de `transactionService.js` (464→337 linhas) para `services/transaction/validation.js`; zero mudança de comportamento. `transactionService.js` fica abaixo de 450 linhas.
- Correção: cursor de mão restaurado nos elementos clicáveis (botões, ligações, selects, summaries, labels) — o preflight do Tailwind v4 tinha-o retirado dos botões; controlos desativados mantêm `not-allowed`.
- Refactor (ADR 006): listagem de movimentos (filtros/ordenação) e leitura por id extraídas de `transactionRepository.js` (536→388 linhas) para `repositories/transaction/queries.js`; zero mudança de comportamento. `transactionRepository.js` fica abaixo de 450 linhas.
- Refactor (ADR 006): apagar perfil com snapshot em auditoria/desfazer extraído de `personService.js` (521→434 linhas) para `services/person/deletion.js`; zero mudança de comportamento. `personService.js` fica abaixo de 450 linhas.
- Refactor (ADR 006): relatório de limpeza só-leitura (deteção de duplicados/sobreposições) extraído de `cleanupService.js` (557→370 linhas) para `services/cleanup/report.js`; zero mudança de comportamento. `cleanupService.js` fica abaixo de 450 linhas.
- Refactor (ADR 006): pares de transferência interna (preview/auto-link/undo) extraídos de `transactionService.js` (642→464 linhas) para `services/transaction/transfers.js`; zero mudança de comportamento.
- Refactor (ADR 006): revisão de duplicados/recorrentes extraída de `organizationService.js` (582→394 linhas) para `services/organization/review.js`; zero mudança de comportamento. `organizationService.js` fica abaixo de 450 linhas.

- Refactor (ADR 006): motor de sugestões de organização extraído de `organizationService.js` (837→582 linhas) para `services/organization/suggestions.js`; zero mudança de comportamento.

- Refactor (ADR 006): ações rápidas/auto-organização extraídas de `TransactionsView.vue` (527→416 linhas) para `composables/useTransactionQuickActions.js`; zero mudança de comportamento. Já não resta nenhum Vue >450 linhas.

- Refactor (ADR 006): modais de movimentos extraídos de `TransactionsView.vue` (592→527 linhas) para `composables/useTransactionModals.js`; zero mudança de comportamento.

- Refactor (ADR 006): fila 1 de triagem (classificar com preview) extraída de `TriageQueues.vue` (467→398 linhas) para `composables/useTriageClassify.js`; zero mudança de comportamento.

- Refactor (ADR 006): ações de dívidas/acertos extraídas de `PeopleDebtsView.vue` (472→413 linhas) para `composables/usePeopleDebtActions.js`; zero mudança de comportamento.

- Refactor (ADR 006): seleção/aplicação de sugestões extraída de `OrganizationSuggestions.vue` (515→413 linhas) para `composables/useSuggestionSelection.js`; zero mudança de comportamento.

- Refactor (ADR 006): sessões/emparelhamento/PIN extraídos de `SystemBackupPanel.vue` (524→420 linhas) para `composables/useSystemAuth.js`; zero mudança de comportamento.

- Refactor (ADR 006): formulários CRUD do planeamento (recorrentes/faturas/orçamentos/reconciliação) extraídos de `PlanningView.vue` (551→267 linhas) para `composables/usePlanningForms.js`; zero mudança de comportamento.

- Refactor (ADR 006): lógica de upload/pré-visualização de extratos extraída de `StatementUploadCard.vue` (616→294 linhas) para `composables/useStatementUpload.js`; zero mudança de comportamento.

- Refactor (ADR 006): upload múltiplo/lote extraído de `importService.js` (510→438 linhas) para `services/import/batch.js` (dependências injetadas, mesma API pública); zero mudança de comportamento.

- Refactor (ADR 006): ações em lote de movimentos extraídas de `TransactionsView.vue` (665→592 linhas) para `composables/useTransactionBulkActions.js`; zero mudança de comportamento.

- Refactor (ADR 006): `process.env` centralizado em `backend/src/config/env.js` (leitura preguiçosa, mesmos valores por omissão); zero mudança de comportamento.

- Refactor (ADR 006): quarentena inteligente + sugestões de regras extraídas de `importService.js` (698→510 linhas) para `services/import/quarantine.js` (injeção de dependências, mesma API pública); zero mudança de comportamento.

- Refactor (ADR 006): perfis de importação + pré-visualização de extratos (parsing, só leitura) extraídos de `importService.js` (848→698 linhas) para `services/import/preview.js` (injeção de dependências, mesma API pública); zero mudança de comportamento.

- Refactor (ADR 006): filas de triagem + automatização segura extraídas de `organizationService.js` (981→837 linhas) para `services/organization/triage.js` (injeção de dependências, mesma API pública); zero mudança de comportamento.

- Auditoria Gemini layout/backlog: canais de pagamento (PayPal/Revolut/CPR/MB Way/Curve) com badge canal/contraparte e fora de selecionar-tudo/aceitar-sugestões; backlog com contadores Selecionados/Prontos/Sem categoria, rótulo dinâmico, destaque aria-invalid + foco no 1.º grupo incompleto e resumo pré-aplicação (grupos/movimentos/€/regras); cartões de limpeza colapsam para barra sticky de uma linha ao deslizar; seletor de idioma visível (PT/EN compacto) na sidebar recolhida.

- Refactor (ADR 006, modularização por domínio): deteção de duplicados/recorrentes extraída de `organizationService.js` (1117→981 linhas) para `services/organization/detection.js`; zero mudança de comportamento.

- Organizar: cartões de ação de limpeza/automação sticky e compactos ao fazer scroll; grupos do backlog pré-preenchidos com sugestões do motor calibrado + confiança, botão aceitar ≥80%, resumo válido/ignorado, validação clara sem categoria (nunca silencioso) e OUTROS (sem entidade) fora das decisões em grupo.

- Layout: conteúdo principal fluido até 1920px (antes centrado a 1152px com grandes margens vazias; Início/Mais deixam de ser mais estreitos) e o seletor de idioma passa a quebrar linha em vez de cortar.

- Majors frontend (Dependabot #117, migração dedicada): Tailwind CSS 4 (CSS-first `@theme`, `@tailwindcss/postcss`, autoprefixer removido, `tailwind.config.js` eliminado), Vite 8 + @vitejs/plugin-vue 6, vue-router 5, lucide-vue-next 1.0, vue 3.5.48. Escala visual preservada (`shadow-sm`→`shadow-xs`, cor de borda por omissão reposta); ADR 005.

- Docs: tabela de download do README passa a nomear os bundles/imagem v1.2.2 publicados; adicionadas notas de release v1.2.2 (PT-PT/EN).

- Segurança: triagem Dependabot — transitivas só de desenvolvimento `tar` (Capacitor CLI), `glob` e `minimatch` (testes) fixadas via overrides npm nas versões corrigidas; o Dependabot passa a cobrir também `apps/mobile` e `apps/desktop`. Sem dependências de runtime nem majors.
- Categorização PR4: painel "Só exceções" no Organizar (100% Ui*, PT-PT/EN) — fila de grupos por impacto € com decisão única (opacos nunca às cegas), execução calibrada com confirmação de lote grande e Desfazer, cartões real vs. bruto com % categorizado e € por confirmar, e cartão de backtest local.

- Categorização PR3: motor calibrado por risco/valor (substitui teto plano ≥95%/<€1.000), Naive Bayes local JS puro com teto 84 (só sugere), backtest temporal com cold-start dry-run, fila de exceções por impacto € com cursor, decisão única por grupo, circuit breaker >200/>€10.000 e auto-pause de regras corrigidas — API `/api/v1/automation/*` com step-up.

- Categorização PR2: grafo de correspondências (classes económicas, candidatos interno/topup/reembolso/pass-through), séries anónimas de débito direto por cadência/valor e métricas real vs. bruto no overview com uma só fonte de efeito por movimento (sem dupla dedução).

- Categorização PR1: fim das sugestões genéricas (`BITO DIRETO`/`COMPRA ESTRANG`/`TRF MBWAY`/`COB REC`, bug de acentos corrigido com NFD partilhado), léxico PT por chaves semânticas resolvidas para a categoria existente (fail-closed, nunca cria nem renomeia; tetos 92/75, fronteira de palavra) e taxonomia limpa de 14 categorias + tags transversais só em instalações novas — BDs existentes ficam intactas.
- Menu lateral desktop recolhível (só ícones, transição fluida, preferência guardada, tooltips/ARIA; mobile intacto) e título/ícone clicável para voltar ao Início, dando mais espaço às tabelas largas.

## 1.2.2 — 2026-12-26

- Correção dos jobs macOS do workflow Release: o GitHub retirou a imagem `macos-14`, cancelando os jobs macOS após 1s; o rascunho passa a usar `macos-15`.

## 1.2.1 — 2026-12-26

- Correção do passo Zip Windows do workflow Release: as aspas escapadas à volta da leitura inline da versão com `node -p` chegavam ao Node com barras (`SyntaxError: Expected unicode escape`), o job `windows-portable` falhava e o fail-fast cancelava os jobs macOS, por isso a v1.2.0 nunca foi publicada. O rascunho em `packaging/release/` passa a ler a versão com `ConvertFrom-Json` nativo do PowerShell, com teste de regressão; falta o dono copiar o rascunho para `.github/workflows/release.yml` antes da tag v1.2.1. A tag v1.2.0 falhada não é movida nem recriada.

- Correção em Pessoas → Sugestões Automáticas: movimentos inelegíveis para acerto (par ligado transferência/reembolso, já alocados ou de outra pessoa) deixam de ser sugeridos e um movimento inelegível já não faz o lote “Associar Selecionados” falhar inteiro sem associar nenhum — os elegíveis são registados, os ignorados são reportados no feedback e cada movimento passa a ficar associado diretamente ao perfil.

- Correção do gate de publicação GHCR: o job de verificação em Ubuntu empacotava o bundle Windows, que a barreira anti cross-packaging do builder partilhado rejeita, e a publicação da imagem falhava desde os bundles portáteis Linux/macOS. O rascunho de workflow em `packaging/security/` passa a empacotar o bundle Linux nativo para o scan de segredos/dados, com teste de regressão; falta o dono copiar o rascunho para `.github/workflows/publish-image.yml`.

## 1.2.0 — 2026-12-26

### Release v1.2.0 PR3/PR4: smoke de utilizador limpo, prova de upgrade e bump (26 dez)

- Smoke integrado de utilizador limpo sem Docker: arranque limpo/bootstrap/401, conta + importação de 120 movimentos (COUNT 120, SUM -19140 cêntimos), triagem em lote com desfazer exato, backup encriptado v2 + Recovery Kit com wipe/restauro e casos negativos, ciclo completo do Cofre e upgrade do schema v1.1.4 com `.pre-v3.bak`, integridade/FK e rollback provado. Checklist manual por SO PT-PT/EN. Versão 1.2.0 em todos os manifestos/lockfiles; sem dependências externas, APK ou sync.

### Release v1.2.0 PR2: bundles portáteis Linux/macOS (25 dez)

- Portáteis zero-Docker Linux x64 (`Abrir-Financas.sh`/`.desktop`) e macOS arm64 (`Abrir-Financas.command`) em paridade com Windows: Node 24 pinado com SHA-256 verificado, dados fora da pasta do programa (XDG/Application Support/`%APPDATA%`), permissões 0700/0600 e `+x` no `.tar.gz`, 3 barreiras `better_sqlite3.node` (runner nativo, cabeçalho ELF/Mach-O/PE, smoke com Node embutido) e prebuilds de outros SOs fora do bundle. Guias familiares PT-PT/EN (`docs/instalar-portatil.pt.md`, `docs/install-portable.md`) e jobs nativos no rascunho `packaging/release/`. Sem bump, deps, APK ou sync.

### Release v1.2.0 PR1: nomes de artefactos e guardas (25 dez)

- Artefactos oficiais com padrão `financas-app-v<ver>-<os>-<arch>[-portable|-desktop].*`; nomes legados renomeados pelo `flatten-release`, que aceita `.tar.gz` (preserva `+x`), recusa o APK de debug nos oficiais e regenera `SHA256SUMS.txt` determinístico. Rerun do `publish-release` apaga assets obsoletos antes do upload `--clobber`. Workflow rascunho: runners nativos (Windows/Linux x64, macOS arm64), sem job Android (telemóvel via PWA + Tailscale).

### Design system no Planeamento e Pessoas/Dívidas + testes frontend (23 dez)

- Planeamento e Pessoas/Dívidas (views + subcomponentes) migrados para os templates Ui*: zero `<table>`/`<button>`/`<input>`/`<select>` crus nesse âmbito (antes 3/78/29/17; depois 185 usos Ui*), subcomponentes abaixo de 300 linhas (painéis de recorrentes/faturas e resumo/movimentos/dívidas do perfil extraídos), modais de Pessoas em `UiModal`, tabelas em `UiDataTable` com cabeçalhos ordenáveis/caption, métricas da previsão/perfil em `UiMetricCard` com subtítulo de âmbito (desde sempre onde aplicável) e seleção em lote uniforme (`useBatchSelection`) nas sugestões de acertos e na associação de movimentos. Aspeto base, temas e PT-PT/EN inalterados.
- Suite de testes frontend com Vitest + Vue Test Utils + jsdom (só dev, versões pinadas exatas, sem addons nativos): componentes Ui*, seleção em lote e formatação PT-PT/EN + rótulos de métricas, com `npm run test:frontend`. O `packaging/ci/ci.yml` preparado corre-a no CI; o workflow ativo só a ganha quando o dono mover esse ficheiro para cima de `.github/workflows/ci.yml`.

### Design system nas vistas principais e onboarding (23 dez)

- Movimentos, Análise e Início (views + subcomponentes) migrados para os templates Ui* (`UiDataTable`, `UiButton`, `UiInput`, `UiSelect`, `UiCheckbox`, `UiModal`, `UiCard`, `UiBadge`, `UiMetricCard`, `UiSegmentedControl`, estados vazio/loading/erro): zero `<table>`/`<button>`/`<input>`/`<select>` crus nesse âmbito (antes 7/66/28/24), subcomponentes abaixo de 300 linhas (insights/filtros/categorias/pessoas da Análise e lógica do backlog por entidade extraídos), sem mudar aspeto base, temas nem o painel de acessibilidade e sem dependências novas.
- WCAG AA nos Ui*: alternadores como `radiogroup` com setas/Home/End, modal com focus trap/Escape bloqueado durante submit e botão fechar rotulado, campos com label/erro acessíveis e foco exposto para atalhos, tabela com caption e cabeçalhos ordenáveis com `aria-sort`.
- Início com a base vazia mostra onboarding leve de 3 passos (importar extrato → ligar transferências → organizar os 10 maiores grupos), ignorável de forma persistente e sem bloquear a navegação. Correção: o modal de transferências internas nunca abria (faltava `open`).

### API-first v1, OpenAPI modular e stats em SQL (23 dez)

- A UI passa a chamar só `/api/v1/...` (porta única em `runtimeConfig.js`; teste grep prova zero pedidos frontend sem versão). O prefixo `/api/...` sem versão fica como alias retrocompatível documentado para clientes antigos; tokens `read` continuam a só ver agregados em `/api/v1`.
- O OpenAPI 3.1 saiu do `app.js` para `backend/src/docs/openapi.js` modular e expandiu para todas as rotas montadas (181 operações), com erros, auth por cookie/token de sessão/bearer e `x-min-scope` por operação (`read`/`write`/`admin`/`session`; admin nunca para agentes, operações em massa/destrutivas exigem sessão reautenticada). Um teste compara o contrato com os routers reais e com a autorização por âmbitos.
- O `statsService` (~740 linhas) foi dividido em módulos pequenos (`services/stats/`: efeitos, transferências, agregações, auditoria); as agregações pesadas do overview passam a SQL parametrizado (modo/datas/contas/pares internos excluídos sempre parâmetros, moeda normalizada uma vez por conta). Métricas inalteradas: hash de reconciliação idêntico antes/depois em dataset rico, totais conferidos à mão nos testes e overview a 60k movimentos verde (~0,5s local, ligeiramente mais rápido que antes).

### Filas de triagem e UI de confirmação de saldo (23 dez)

- O Organizar abre agora com triagem limpa em 4 filas com contadores honestos e impacto em cêntimos: Por Categorizar (grupos sem categoria), Transferências por Ligar (pares internos prováveis mais TRF sem par, que continua a contar nos totais), Quarentena & Duplicados e Enriquecimento pessoa/tag colapsado por defeito. O contador principal só conta ação real (movimentos distintos das filas 1-3 mais itens em quarentena); o enriquecimento, incluindo sugestões só-tag, nunca o inflaciona. Nova API: `GET /api/v1/automation/triage`, `POST /api/v1/automation/triage/classify-preview` (pré-visualização de quantos afeta e da regra opcional, sem alterar nada) e `POST /api/v1/automation/triage/classify-group` (classifica um grupo inteiro de 200+ num clique, ids recalculados no servidor, guarda `expected_count`, criação de regra estritamente opt-in, desfazer atómico pelo undo de lote de organização existente). O modal de backlog por grupos também deixou de criar regras por defeito.
- Confirmar Saldo com o Banco em Contas e Organizar consome os endpoints de checkpoints existentes: introduzir saldo do banco e data, ver a divergência por intervalo e o estado reconciliado, com histórico recente de checkpoints. A UI de triagem e saldo usa só os templates Ui* do design system (lista/barra de lote, modal, badge, botão, estados vazio/erro), mobile-first, PT-PT/EN.

### Checkpoints de saldo, bloqueio manual e conflitos no desfazer (23 dez)

- A migração 2 adiciona `transactions.updated_at` e `account_balance_checkpoints`, migrando o saldo/data/maior id de movimento do extrato de cada conta para o histórico de checkpoints (`accounts.statement_*` fica como espelho do checkpoint mais recente para os cálculos de saldo existentes). Nova API: `GET/POST /api/v1/accounts/:id/checkpoints` lista/cria checkpoints com divergência por intervalo em cêntimos (saldo do checkpoint menos o esperado a partir do checkpoint anterior mais os movimentos incluídos; no primeiro intervalo, a partir do saldo inicial). A importação de extratos regista checkpoints automaticamente.
- A importação e a automação nunca criam categorias automaticamente: um comerciante conhecido só categoriza se a categoria já existir, senão o movimento fica sem categoria (`category_id` NULL) para rever. Regras/auto-organizar só tocam em movimentos com `category_id IS NULL AND is_locked = 0`.
- Edições manuais de classificação (individual, lote, sugestões confirmadas, ligações manuais) gravam `is_locked = 1` e `classification_source = 'manual'` (valores existentes em minúsculas mantidos). As ações em lote registam `after_json`; desfazer um lote editado depois devolve `409 UNDO_CONFLICT` e só avança com `force: true` explícito (a UI pede confirmação primeiro).

### Fundação de migrações versionadas (23 dez)

- As migrações da base de dados passam a versionadas (`user_version`), aditivas e transacionais, com backup pré-migração verificado e rollback total em caso de falha. A migração 1 adiciona campos de classificação auditável (`payment_method`, `normalized_key`, `classification_source`, `confidence`, `is_locked`, `review_status`) com backfill só do derivável, e estende `audit_log` com `after_json`. Categorias continuam planas; reembolsos/dívidas sem alterações.

### TRF sem par volta a contar (23 dez)

- Correção: `TRF` sem categoria e sem par simétrico é meio de pagamento, não natureza, e volta a contar nos totais/relatórios (excluí-lo criou balanço falso de -160 mil €). Só pares internos detetados/ligados saem; TRF sem par fica sinalizado para revisão.

### Ligar transferências internas em lote (23 dez)

- As transferências internas abrem agora uma lista de revisão com confiança por par: selecionar em lote por limiar (≥80/85/95%), todas ou nenhuma, confirmar e ligar os pares selecionados (com desfazer); `TRF` simples conta como pista de transferência.

### Design system e biblioteca de templates de lote (23 dez)

- Biblioteca UI reutilizável (`components/ui`: botões, inputs, modal, cartões, badges, alertas, estados vazio/loading/erro, tabela, barra/lista de lote) com tokens de espaçamento/tipografia/raio/sombra, documentada em `docs/design-system.pt.md` incluindo templates futuros. A seleção em lote uniforme (`useBatchSelection` + `UiBatchToolbar`) passa a servir os possíveis duplicados e o backlog por entidade, que pode selecionar grupos e aplicar categoria do lote ou nova categoria criada, criando entidades/regras em lote com relatório de falhas parciais.

### Auto-lock conta atividade real (23 dez)

- O auto-lock já não bloqueia a página durante uso ativo: interação real (clique, tecla, toque, scroll) envia um heartbeat de atividade limitado que reseta o relógio de inatividade, mesmo sem outros pedidos à API. O polling sozinho continua a não manter a sessão viva, e um heartbeat nunca desbloqueia uma sessão já bloqueada.

### Seleção de duplicados por confiança (23 dez)

- Os possíveis duplicados passam a poder selecionar-se em lote e o lote também pode manter os dois movimentos (ignorar todos os pares selecionados, com desfazer), não só apagar um de cada par. O Sistema mostra uma secção visível de Bloqueio automático com opções incluindo Nunca e guardar próprio para o tempo de inatividade.
- Os possíveis duplicados passam a poder selecionar-se em lote por limiar de confiança (≥80%, ≥85%, ≥95%, com contagens), todas ou nenhuma; todos os pares têm caixa de lote, não só os ≥95% exatos. Apagar o lote pede confirmação, com aviso extra quando inclui pares abaixo de 95% de confiança, e pode ser desfeito.

### Correção sugestões de organização (23 dez)

- Aplicar todas as sugestões selecionadas já não entra em loop de "as sugestões mudaram" quando inclui itens de baixa confiança. Compras positivas (reembolsos/anulações) já não recebem sugestão de categoria de despesa, e códigos de loja BK (Burger King) são sugeridos como restauração em vez de herdarem uma categoria errada do histórico. A categorização inicial passa a obter-ou-criar categorias, por isso importar muitos ficheiros já não falha com UNIQUE categories.name em categorias com acentos.

### Personalização de aparência (23 dez)

- Painel de aparência ganha paletas de cor principal (verde/azul/roxo/laranja/rosa, contraste AA em claro e escuro) e largura do conteúdo (estreita/normal/larga), guardadas no dispositivo com tema/densidade/tamanho de texto.

### Onboarding família: importar (23 dez)

- Importar um extrato bancário nunca cai em Dinheiro por defeito: nenhuma conta vem pré-selecionada, "criar/usar conta detetada" vem ligado com confirmação clara do destino, e o backend recusa extrato bancário detetado numa conta de dinheiro. Avisos de duplicados/sobreposição explicam a quarentena em linguagem simples. Comerciantes/entidades portugueses conhecidos são categorizados automaticamente na primeira importação, mesmo sem regras.

### UI mais calma e importar acessível (23 dez)

- Importar extrato é agora botão visível em Movimentos e em Mais → Dados e sistema; secções reagrupadas. Botão Bloquear no cabeçalho bloqueia a sessão com o PIN (ou leva a Sistema para definir um). Em português diz Entradas em vez de Receitas. Análise mais calma: auditoria dos cálculos e resumo por pessoa começam fechados e o âmbito dos totais aparece uma vez.

### Correção apagar base de dados (23 dez)

- Apagar a base de dados pede agora o PIN sempre, nesse pedido: uma
  reautenticação dos últimos 5 minutos já não chega. PIN errado volta
  a pedir; nada é apagado.
- Apagar a base de dados volta a funcionar em Docker: o endereço do
  gateway da bridge do contentor é aceite em modo container-local-only
  (porta publicada só em loopback do host, sem cabeçalhos forwarded,
  Host/Origin loopback; sessão + PIN continuam obrigatórios).
  O pedido de PIN vem agora antes da verificação local, e o feedback de
  sucesso/erro aparece junto ao botão de apagar, não só no banner do
  topo da página.

### Correções backend da auditoria (22 dez)

- Segurança: apagar a base de dados exige socket loopback real; a
  reautenticação (step-up) cobre também automação, edições em lote,
  acertos em lote, undos destrutivos e deletes com cascata; `/health` e
  `/auth/status` expõem só o mínimo; o alias `/api/v1` partilha o limite
  de pedidos com `/api`; a Recovery Key ganha checksum (chaves antigas
  continuam a funcionar); apagar a BD remove também chaves de backup
  preservadas e ficheiros de rollback/staging de restauro em claro.
- Correção monetária: movimentos retroativos criados depois do extrato
  passam a mexer no saldo; fundir contas com extrato já não perde nem
  duplica dinheiro (o undo repõe os dois extratos); o restauro bloqueia
  escritas (503) em vez de perder alterações concorrentes; desfazer
  deletes repõe ligações e referências (dívidas, faturas, objetivos, …).
- Multi-moeda: totais principais só em EUR, com divisão por moeda e
  aviso, em estatísticas, relatórios/CSV, orçamentos, previsão,
  insights, investimentos e snapshots de património (os componentes
  passam a somar o total); a importação ignora linhas noutra moeda que
  a da conta.
- Validação: input malformado devolve 400 em vez de 500, tetos
  realistas em prazo de crédito/intervalo de recorrentes/previsões,
  integridade de dívidas/acertos, ligação de movimentos validada,
  aplicar regras só preenche campos vazios e é desfazível, recorrentes
  mantêm o dia âncora, datas impossíveis (31/02) são ignoradas por
  linha em vez de rejeitar o ficheiro.
- Testes: cada ficheiro de teste corre com a sua base de dados
  temporária; a suite backend é determinística e já não toca na BD
  por omissão.

- Listas acionáveis em todo o lado: insights, alertas/eventos da previsão,
  orçamentos e contribuições de objetivos ligam ou agem sobre os registos;
  objetivos, créditos e bens do património podem ser editados, não só
  criados/eliminados.
- Auto-organizar e auto-ligar transferências pedem confirmação primeiro; os
  totais indicam âmbito/período, os botões têm aria-labels contextuais e já
  não aparece português em modo inglês.
- "Hoje" usa o fuso horário local (nunca UTC); só o dicionário do idioma
  ativo é descarregado (chunks PT/EN preguiçosos).

- Backup saiu de Organizar para Mais → Sistema ("Backup e segurança");
  a rota antiga do backup em Organizar (`/organizar?tab=BACKUP`, e
  `/backup`) redireciona para lá. Organizar fica só com Importar,
  Limpeza e Contas/categorias/regras.
- Labels de navegação mais claras (sem "Estrutura & Motor"/"Regras 2.0";
  o título da página Sistema passa a coincidir com a navegação), uma
  única lista de rotas de "Mais" para sidebar e navegação móvel, e
  ficheiros frontend mais pequenos (vistas Movimentos e
  Sistema/Organizar partidas em componentes/composables), sem mudar
  comportamento.
- Início/Organizar mais rápidos (o badge já não bloqueia o servidor).
- Revisão acionável de duplicados e recorrentes, com desfazer.
- Transferências internas fora dos totais de receitas/despesas; painel de auditoria dos cálculos.
- Pré-visualização de confirmação antes de importar (conta, período, totais, saldos, duplicados).
- Diagnóstico anonimizado e zona de perigo para apagar a base de dados com proteção.
- Modais bloqueiam duplo-submit e mostram erros de guardar dentro do modal; a pré-visualização de importação fica inválida (importar bloqueado) ao mudar conta/perfil/mapeamento; botões destrutivos com contraste AA no tema escuro.
- Limpeza assistida: fundir contas/pessoas/categorias/tags duplicadas, duplicados exatos em lote, regras sem uso/duplicadas, nomes parecidos com confirmação.

## 1.1.4 — 2026-12-20

- Primeira release publicada descarregar-e-abrir: zip portátil Windows,
  instaladores desktop (Windows/macOS/Linux), APK Android (debug/sideload) e
  `SHA256SUMS.txt`. Builds sem assinatura.
- Interface calma com 5 destinos (Início, Movimentos, Organizar, Análise, Mais),
  tabelas ordenáveis, sessões persistentes, ecrã de bloqueio por PIN.
- Web/PWA, desktop (Tauri) e mobile (Capacitor) com a mesma interface;
  a base de dados fica no PC/servidor.

## 1.0.0 — 2026-12-18

- Finanças pessoais só locais: importação universal de extratos (CSV/TSV,
  XLS/XLSX, OFX/QFX, QIF, MT940, PDF Santander), quarentena e anti-duplicados.
- Backups encriptados e kit de recuperação, autenticação local com
  emparelhamento, Cofre encriptado opcional, interface bilingue EN + PT-PT.
- Instaladores Docker de 1 clique e imagem GHCR.
