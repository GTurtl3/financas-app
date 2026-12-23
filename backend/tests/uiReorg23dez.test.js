import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=(p)=>fs.readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('importar acessível em Movimentos e Mais',()=>{
 assert.match(read('frontend/src/components/transactions/TransactionsActionsHeader.vue'),/to="\/importar"/);
 assert.match(read('frontend/src/views/MoreView.vue'),/to: '\/importar'/);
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
