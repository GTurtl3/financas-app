import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=(p)=>fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('importar acessível sem duplicar em Avançado',()=>{
 assert.match(read('frontend/src/components/transactions/TransactionsActionsHeader.vue'),/to="\/importar"/);
 assert.doesNotMatch(read('frontend/src/views/MoreView.vue'),/to: '\/importar'/);
});
test('botão bloquear usa lock da sessão',()=>{
 const s=read('frontend/src/components/layout/AppLayout.vue');
 assert.match(s,/authService\.lock\(\)/); assert.match(s,/financas:session-locked/); assert.match(s,/t\('Bloquear'\)/);
});
test('Entradas em PT e menos bloat na Análise',()=>{
 const pt=read('frontend/src/i18n/pt.js');
 assert.match(pt,/"Entradas": "Entradas"/); assert.doesNotMatch(pt,/Receita/);
 const stats=read('frontend/src/views/StatsView.vue');
 assert.match(stats,/<details v-if="overviewData\.audit"/);
 assert.doesNotMatch(stats,/subtitle="totalsScope"/);
});
test('personalização: cor principal e largura persistentes',()=>{
 const panel=read('frontend/src/components/layout/AccessibilityPanel.vue');
 assert.match(panel,/accent/); assert.match(panel,/layout/); assert.match(panel,/financas-accessibility/);
 const css=read('frontend/src/style.css');
 for(const a of ['azul','roxo','laranja','rosa']) assert.match(css,new RegExp(`data-accent="${a}"`));
 assert.match(css,/data-layout="larga"/);
});
