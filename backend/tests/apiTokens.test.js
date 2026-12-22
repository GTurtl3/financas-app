import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from '../src/app.js';
import { ensureInstanceSecret, createBootstrapCode } from '../src/auth/localAuth.js';
import { authorizeApiAccess } from '../src/auth/apiTokens.js';

async function start(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fin-api-'));
  const databasePath=path.join(dir,'financas.sqlite');
  const secret=ensureInstanceSecret(databasePath);
  const app=createApp({auth:{databasePath,secret}});
  const server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
  t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${server.address().port}`;
  const boot=await fetch(`${base}/auth/bootstrap?code=${encodeURIComponent(createBootstrapCode(secret))}`,{redirect:'manual'});
  return {base,dir,cookie:(boot.headers.get('set-cookie')||'').split(';')[0]};
}
const json=(method,headers,body)=>({method,headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});

test('âmbitos: read só agregados v1, write sem delete/sensível, admin total',()=>{
  assert.equal(authorizeApiAccess({scope:'read'},'GET','/v1/stats/dashboard'),true);
  assert.equal(authorizeApiAccess({scope:'read'},'GET','/v1/transactions'),false);
  assert.equal(authorizeApiAccess({scope:'read'},'GET','/stats/dashboard'),false);
  assert.equal(authorizeApiAccess({scope:'read'},'POST','/v1/stats/dashboard'),false);
  assert.equal(authorizeApiAccess({scope:'write'},'POST','/transactions'),true);
  assert.equal(authorizeApiAccess({scope:'write'},'DELETE','/transactions/1'),false);
  assert.equal(authorizeApiAccess({scope:'write'},'POST','/backup/run'),false);
  assert.equal(authorizeApiAccess({scope:'admin'},'DELETE','/transactions/1'),true);
});

test('criar/listar/revogar: token fin_ uma vez, disco só hash',async(t)=>{
  const {base,dir,cookie}=await start(t);
  const created=await fetch(`${base}/api/auth/api-tokens`,json('POST',{cookie},{label:'agente',scope:'read',expires_days:30}));
  assert.equal(created.status,201);
  const body=await created.json();
  assert.match(body.token,/^fin_/);
  const onDisk=fs.readFileSync(path.join(dir,'api-tokens.json'),'utf-8');
  assert.equal(onDisk.includes(body.token),false);
  if(process.platform!=='win32') assert.equal(fs.statSync(path.join(dir,'api-tokens.json')).mode&0o777,0o600);
  const list=await (await fetch(`${base}/api/auth/api-tokens`,{headers:{cookie}})).json();
  assert.equal(list.tokens.length,1); assert.equal(list.tokens[0].token,undefined);
  const auth={authorization:`Bearer ${body.token}`};
  assert.equal((await fetch(`${base}/api/v1/stats/dashboard`,{headers:auth})).status,200);
  assert.equal((await fetch(`${base}/api/v1/transactions`,{headers:auth})).status,403);
  assert.equal((await fetch(`${base}/api/auth/api-tokens`,{headers:auth})).status,401);
  assert.equal((await fetch(`${base}/api/v1/stats/dashboard`,{headers:{authorization:'Bearer fin_invalido'}})).status,401);
  assert.equal((await fetch(`${base}/api/auth/api-tokens/${body.id}`,{method:'DELETE',headers:{cookie}})).status,200);
  assert.equal((await fetch(`${base}/api/v1/stats/dashboard`,{headers:auth})).status,401);
});
