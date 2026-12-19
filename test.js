const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
test('account, case, inventory, demo request, isolation, session',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fg-test-'));
 const child=spawn(process.execPath,['server.js'],{env:{...process.env,NODE_ENV:'test',PORT:'0',DATA_DIR:dir,ADMIN_NICK:'Player_1',ADMIN_KEY:'test-secret-for-admin-only-1234567890'},stdio:['ignore','pipe','inherit']});
 try{
 const port=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('startup timeout')),5000);child.stdout.on('data',c=>{const p=String(c).match(/listening on (\d+)/);if(p){clearTimeout(timeout);resolve(p[1])}});child.on('exit',()=>{clearTimeout(timeout);reject(Error('process exited'))})});
 const base='http://localhost:'+port; let cookie='';
 const call=async(url,body,override={})=>{const res=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-FunGrade':'1',Cookie:cookie,...override},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return {status:res.status,data:await res.json()}};
 assert.equal((await fetch(base+'/')).status,200);
 const cat=await call('/api/catalog');assert.equal(cat.data.cases.length,3);
 const apple=cat.data.catalog.find(x=>x.id==='kom_apple');assert.equal(apple.value,3);
 assert.deepEqual(cat.data.welcomeOdds,cat.data.cases[0].odds);
 for(const box of cat.data.cases){
  const total=box.odds.reduce((sum,x)=>sum+x.weight,0);
  assert.ok(Math.abs(box.odds.reduce((sum,x)=>sum+x.chance,0)-100)<1e-9);
  for(const x of box.odds){assert.equal(x.chance,x.weight/total*100);assert.equal(x.value,cat.data.catalog.find(i=>i.id===x.id).value);}
 }
 assert.equal(cat.data.catalog.find(x=>x.id==='golden_apple').value,60);
 assert.equal((await call('/api/register',{nick:'Player_1',password:'short',anarchy:'1'})).status,400);
 const account={nick:'Player_1',password:'testpassword123',anarchy:'Анархия 1'};
 assert.equal((await call('/api/register',account,{'X-FunGrade':'no'})).status,403);
 assert.equal((await call('/api/register',account)).data.user.coins,0);
 assert.equal((await call('/api/case/open',{caseId:'starter'})).status,400);
 assert.equal((await call('/api/welcome',{})).status,200);assert.equal((await call('/api/welcome',{})).status,400);
 assert.equal((await call('/api/admin/grant',{nick:'Player_1',amount:500,key:'wrong'})).status,403);
 assert.equal((await call('/api/admin/grant',{nick:'Player_1',amount:500,key:'test-secret-for-admin-only-1234567890'})).status,200);
 assert.equal((await call('/api/case/open',{caseId:'starter'})).data.user.coins,400);
 const inv=(await call('/api/inventory')).data.items;assert.equal(inv.length,2);
 const req=await call('/api/withdraw',{inventoryIds:[inv[0].id]});assert.equal(req.status,200);assert.match(req.data.telegramUrl,/t.me\/pashkoboss/);
 const first=cookie;
 await call('/api/logout',{});assert.equal((await call('/api/inventory')).status,401);
 await call('/api/register',{...account,nick:'Player_2'});assert.equal((await call('/api/admin/grant',{nick:'Player_2',amount:100,key:'test-secret-for-admin-only-1234567890'})).status,403);assert.equal((await call('/api/sell',{inventoryId:inv[0].id})).status,400);
 await call('/api/logout',{});assert.equal((await call('/api/login',account)).status,200);assert.notEqual(cookie,first);
 assert.equal((await call('/api/sell',{inventoryId:inv[0].id})).data.user.coins,400+inv[0].value);
 assert.equal((await call('/api/inventory')).data.items.length,1);
 // Seed a known item so this test does not depend on case RNG.
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(path.join(dir,'fungrade-v2.sqlite'));
 const user=db.prepare('SELECT id FROM users WHERE nick=?').get(account.nick);
 const id=Number(db.prepare('INSERT INTO inventory(user_id,item_id) VALUES(?,?)').run(user.id,'kom_apple').lastInsertRowid);
 const before=db.prepare('SELECT COUNT(*) AS n FROM inventory WHERE user_id=? AND item_id=?').get(user.id,'golden_apple').n;
 db.close();
 const upgrade=await call('/api/upgrade',{inventoryId:id,targetId:'golden_apple',chance:100,roll:0,success:true});
 assert.equal(upgrade.status,200);assert.equal(upgrade.data.chance,3);
 assert.ok(Number.isInteger(upgrade.data.roll)&&upgrade.data.roll>=0&&upgrade.data.roll<100);
 assert.equal(upgrade.data.success,upgrade.data.roll<upgrade.data.chance);
 const after=(await call('/api/inventory')).data.items;
 assert.ok(!after.some(x=>x.id===id));
 assert.equal(after.filter(x=>x.item_id==='golden_apple').length,before+Number(upgrade.data.success));
 assert.equal((await call('/api/upgrade',{inventoryId:id,targetId:'golden_apple'})).status,400);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));fs.rmSync(dir,{recursive:true,force:true})}
});

