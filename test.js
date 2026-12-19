const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
test('account, case, inventory, demo request, isolation, session',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fg-test-'));
 const child=spawn(process.execPath,['server.js'],{env:{...process.env,NODE_ENV:'test',PORT:'0',DATA_DIR:dir,ADMIN_NICK:'Owner_1',ADMIN_PASSWORD:'owner-test-password123',ADMIN_KEY:'test-secret-for-admin-only-1234567890'},stdio:['ignore','pipe','inherit']});
 try{
 const port=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('startup timeout')),5000);child.stdout.on('data',c=>{const p=String(c).match(/listening on (\d+)/);if(p){clearTimeout(timeout);resolve(p[1])}});child.on('exit',()=>{clearTimeout(timeout);reject(Error('process exited'))})});
 const base='http://localhost:'+port; let jar=new Map();const cookies=()=>[...jar].map(([k,v])=>k+'='+v).join('; ');
 const call=async(url,body,override={})=>{const res=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-FunGrade':'1',Cookie:cookies(),...override},body:body===undefined?undefined:JSON.stringify(body)});for(const c of res.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');if(v)jar.set(k,v);else jar.delete(k);}return {status:res.status,data:await res.json()}};
 const html=await fetch(base+'/');assert.equal(html.status,200);assert.match(await html.text(),/id="gameContent" class="hidden"/);await call('/api/me');
 const cat=await call('/api/catalog');assert.equal(cat.data.cases.length,3);
 assert.ok(!cat.data.catalog.some(x=>x.id==='kom_apple'));
 const prices={golden_apple:1,beast_sphere:5,ares_sphere:10,chaos:7,sleeping_potion:12,netherite_set_z5:16,crusher_sword:32,crusher_mace:37,crusher_talisman:197,punisher_talisman:179,rage_talisman:12,hydra_sphere:14,airdrop:21,chunk_loader_3x3:39,damager:32,spawner_100:57,crusher_set:34,divine_touch:33,crusher_pickaxe:26};
 for(const [id,value] of Object.entries(prices))assert.equal(cat.data.catalog.find(x=>x.id===id)?.value,value,id);
 assert.equal(cat.data.catalog.find(x=>x.id==='golden_apple').name,'Зачарованное золотое яблоко (Комовское)');
 assert.deepEqual(cat.data.welcomeOdds.map(({id,quantity,value,chance})=>({id,quantity,value,chance})),[1,2,3].map((quantity,i)=>({id:'golden_apple',quantity,value:quantity,chance:[60,30,10][i]})));
 for(const box of cat.data.cases){
  const total=box.odds.reduce((sum,x)=>sum+x.weight,0);
  assert.ok(Math.abs(box.odds.reduce((sum,x)=>sum+x.chance,0)-100)<1e-9);
  for(const x of box.odds){assert.equal(x.chance,x.weight/total*100);assert.equal(x.value,cat.data.catalog.find(i=>i.id===x.id).value);for(const y of box.odds)if(x.value<y.value)assert.ok(x.chance>=y.chance);}
 }
 
 assert.equal((await call('/api/register',{nick:'Player_1',password:'short',anarchy:'1'})).status,400);
 const account={nick:'Player_1',password:'testpassword123',anarchy:'Анархия 1'};
 assert.equal((await call('/api/register',account,{'X-FunGrade':'no'})).status,403);
 assert.equal((await call('/api/register',{...account,nick:'OWNER_1'})).status,409);
 assert.equal((await call('/api/register',account)).data.user.coins,0);
 assert.equal((await call('/api/register',{...account,nick:'Player_2'})).status,409);
 assert.equal((await call('/api/case/open',{caseId:'starter'})).status,400);
 const welcome=await call('/api/welcome',{});assert.equal(welcome.status,200);
 assert.ok(welcome.data.user.welcome_next_at-Date.now()>47*3600*1000);
 const quantity=welcome.data.item.quantity;assert.ok([1,2,3].includes(quantity));
 assert.equal(welcome.data.item.value,quantity);assert.equal(welcome.data.user.coins,0);
 const starterItems=(await call('/api/inventory')).data.items;
 assert.equal(starterItems.length,quantity);assert.ok(starterItems.every(x=>x.item_id==='golden_apple'&&x.value===1));
 assert.equal((await call('/api/welcome',{})).status,400);
 assert.equal((await call('/api/admin/grant',{nick:'Player_1',amount:500,key:'test-secret-for-admin-only-1234567890'})).status,403);
 await call('/api/logout',{});
 assert.equal((await call('/api/login',{nick:'Owner_1',password:'owner-test-password123'})).data.user.admin,true);
 assert.equal((await call('/api/admin/grant',{nick:'Player_1',amount:500,key:'wrong'})).status,403);
 assert.equal((await call('/api/admin/grant',{nick:'Player_1',amount:500,key:'test-secret-for-admin-only-1234567890'})).status,200);
 await call('/api/logout',{});await call('/api/login',account);
 assert.equal((await call('/api/case/open',{caseId:'starter'})).data.user.coins,400);
 const inv=(await call('/api/inventory')).data.items;assert.equal(inv.length,quantity+1);
 const low=inv.find(x=>x.value===1);assert.equal((await call('/api/withdraw',{inventoryIds:[low.id]})).status,400);
 const requestDb=new (require('node:sqlite').DatabaseSync)(path.join(dir,'fungrade-v2.sqlite'));const requestUser=requestDb.prepare('SELECT id FROM users WHERE nick=?').get(account.nick);
 const requestItem=Number(requestDb.prepare('INSERT INTO inventory(user_id,item_id) VALUES(?,?)').run(requestUser.id,'spawner_100').lastInsertRowid);
 const req=await call('/api/withdraw',{inventoryIds:[requestItem]});assert.equal(req.status,200);assert.equal(req.data.total,57);assert.match(req.data.telegramUrl,/t.me\/pashkoboss/);
 requestDb.prepare('DELETE FROM inventory WHERE id=?').run(requestItem);requestDb.close();
 const first=jar.get('fg');
 await call('/api/logout',{});assert.equal((await call('/api/inventory')).status,401);
 assert.equal((await call('/api/register',{...account,nick:'Player_2'})).status,201);assert.equal((await call('/api/admin/grant',{nick:'Player_2',amount:100,key:'test-secret-for-admin-only-1234567890'})).status,403);assert.equal((await call('/api/sell',{inventoryId:inv[0].id})).status,400);
 await call('/api/logout',{});assert.equal((await call('/api/register',{...account,nick:'Player_3'})).status,403);
 jar.clear();assert.equal((await call('/api/register',{...account,nick:'Player_3'},{'X-Forwarded-For':'203.0.113.9'})).status,403);
 assert.equal((await call('/api/login',account)).status,200);assert.notEqual(jar.get('fg'),first);
 assert.equal((await call('/api/sell',{inventoryId:inv[0].id})).data.user.coins,400+inv[0].value);
 assert.equal((await call('/api/inventory')).data.items.length,quantity);
 // Seed a known item so this test does not depend on case RNG.
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(path.join(dir,'fungrade-v2.sqlite'));
 const user=db.prepare('SELECT id FROM users WHERE nick=?').get(account.nick);
 const id=Number(db.prepare('INSERT INTO inventory(user_id,item_id) VALUES(?,?)').run(user.id,'kom_apple').lastInsertRowid);
 const before=db.prepare('SELECT COUNT(*) AS n FROM inventory WHERE user_id=? AND item_id=?').get(user.id,'beast_sphere').n;
 db.close();
 const legacy=(await call('/api/inventory')).data.items.find(x=>x.id===id);assert.equal(legacy.item_id,'golden_apple');assert.equal(legacy.value,1);
 const preview=(await call('/api/inventory')).data.upgrade;
 const displayed=preview.chances.golden_apple.beast_sphere;
 assert.ok([6,7,8,9,10,11,12,13,14,15].some(p=>displayed===15*(100-p)/100));
 assert.deepEqual((await call('/api/inventory')).data.upgrade,preview);
 assert.equal((await call('/api/upgrade',{inventoryId:id,targetId:'beast_sphere',quote:'wrong'})).status,409);
 const upgrade=await call('/api/upgrade',{inventoryId:id,targetId:'beast_sphere',quote:preview.token,chance:100,roll:0,success:true});
 assert.equal(upgrade.status,200);assert.equal(upgrade.data.chance,displayed);
 assert.ok(upgrade.data.roll>=0&&upgrade.data.roll<100);
 assert.notEqual((await call('/api/inventory')).data.upgrade.token,preview.token);
 assert.equal(upgrade.data.success,upgrade.data.roll<upgrade.data.chance);
 const after=(await call('/api/inventory')).data.items;
 assert.ok(!after.some(x=>x.id===id));
 assert.equal(after.filter(x=>x.item_id==='beast_sphere').length,before+Number(upgrade.data.success));
 assert.equal((await call('/api/upgrade',{inventoryId:id,targetId:'beast_sphere'})).status,400);
 const coinPreview=(await call('/api/inventory')).data.upgrade,coinsBefore=(await call('/api/me')).data.user.coins;
 const balanceBefore=(await call('/api/inventory')).data.items.length;
 const payload={mode:'coins',amount:10,targetId:'hydra_sphere',quote:coinPreview.token};
 for(const amount of [-1,0,1.5,14,999999])assert.equal((await call('/api/upgrade',{...payload,amount})).status,400);
 assert.equal((await call('/api/upgrade',{...payload,quote:'wrong'})).status,409);
 assert.equal((await call('/api/me')).data.user.coins,coinsBefore);
 const coinResult=await call('/api/upgrade',payload);
 assert.equal(coinResult.status,200);assert.equal(coinResult.data.chance,coinPreview.coinChances[Math.floor(10/14*75)]);
 assert.equal(coinResult.data.user.coins,coinsBefore-10);
 assert.equal((await call('/api/inventory')).data.items.length,balanceBefore+Number(coinResult.data.success));
 assert.equal((await call('/api/upgrade',payload)).status,409);
 assert.equal((await call('/api/me')).data.user.coins,coinsBefore-10);
 const finalDb=new DatabaseSync(path.join(dir,'fungrade-v2.sqlite'));
 finalDb.prepare('UPDATE users SET welcome_next_at=? WHERE id=?').run(Date.now()-1000,user.id);
 const seedIds=['golden_apple','beast_sphere'].map(item=>Number(finalDb.prepare('INSERT INTO inventory(user_id,item_id) VALUES(?,?)').run(user.id,item).lastInsertRowid));
 finalDb.close();const nextWelcome=await call('/api/welcome',{});assert.equal(nextWelcome.status,200);assert.ok(nextWelcome.data.user.welcome_next_at>Date.now()+47*3600*1000);
 assert.equal((await call('/api/welcome',{})).status,400);
 assert.equal((await call('/api/sell',{inventoryIds:[seedIds[0],99999999]})).status,400);
 assert.equal((await call('/api/me')).data.user.coins,coinsBefore-10);
 const bulk=await call('/api/sell',{inventoryIds:[...seedIds,seedIds[0]]});assert.equal(bulk.status,200);assert.equal(bulk.data.total,6);assert.equal(bulk.data.sold,2);assert.equal(bulk.data.user.coins,coinsBefore-4);
 assert.equal((await call('/api/sell',{inventoryIds:seedIds})).status,400);
 }finally{child.kill();await new Promise(r=>child.once('exit',r));fs.rmSync(dir,{recursive:true,force:true})}
});


