'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),createPromos=require('./promos');
const fs=require('fs'),os=require('os'),path=require('path'),{spawn}=require('child_process');
test('monthly helper codes: identity, exact rewards, replay, expiry, revocation',()=>{
 let now=Date.parse('2026-12-31T21:58:00Z');
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;CREATE TABLE users(id INTEGER PRIMARY KEY,nick TEXT UNIQUE COLLATE NOCASE,coins INTEGER NOT NULL DEFAULT 0);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);INSERT INTO users(id,nick) VALUES(1,\'vh4ka1\'),(2,\'Player\'),(3,\'Owner\'),(4,\'Other\');');
 const history=[],tx=fn=>{db.exec('BEGIN IMMEDIATE');try{let r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 const p=createPromos({db,tx,log:(...x)=>history.push(x),fail:(status,message)=>Object.assign(Error(message),{status}),now:()=>now});
 const coins=id=>db.prepare('SELECT coins FROM users WHERE id=?').get(id).coins;
 assert.equal(p.price(2,30),30);
 assert.throws(()=>p.create(1,'Polarka'),e=>e.status===409);
 const start=now;const discount=p.redeem(3,'pOlArKa');
 assert.equal(discount.discount,20);assert.equal(discount.discountUntil,start+48*3600000);
 assert.equal(p.price(3,10),8);assert.equal(p.price(3,25),20);assert.equal(p.price(3,50),40);assert.equal(p.price(3,30),24);
 assert.equal(p.price(2,30),30);
 assert.throws(()=>p.redeem(3,'POLARKA'),e=>e.status===409);
 assert.equal(p.isHelper(1),true);assert.equal(p.isHelper(2),false);
 assert.throws(()=>p.create(2,'HACK'),e=>e.status===403);
 assert.throws(()=>p.create(1,'a'),e=>e.status===400);
 assert.equal(p.info(1).canCreate,true);assert.equal(p.create(1,'Vh4ka1').code,'VH4KA1');
 assert.throws(()=>p.create(1,'SECOND'),e=>e.status===409);
 assert.throws(()=>p.redeem(1,'VH4KA1'),e=>e.status===403);
 assert.equal(p.redeem(2,'vh4ka1').reward,10);assert.equal(coins(1),10);assert.equal(coins(2),10);
 assert.throws(()=>p.redeem(2,'VH4KA1'),e=>e.status===409);assert.equal(coins(1),10);
 assert.equal(p.redeem(4,'vh4ka1').reward,10);assert.equal(coins(1),20);assert.equal(p.info(1).count,2);
 now=Date.parse('2026-12-31T22:02:00Z');
 assert.equal(p.info(1).month,'2027-01');assert.equal(p.info(1).canCreate,true);
 assert.throws(()=>p.redeem(2,'VH4KA1'),e=>e.status===404);
 assert.throws(()=>p.create(1,'VH4KA1'),e=>e.status===409);
 p.create(1,'JANUARY');p.redeem(2,'JANUARY');assert.equal(coins(2),20);assert.equal(coins(1),30);
 assert.equal(p.assign(3,false).enabled,false);assert.throws(()=>p.redeem(4,'JANUARY'),e=>e.status===404);
 assert.equal(p.assign(3,true).enabled,true);p.redeem(4,'JANUARY');assert.equal(coins(1),40);assert.equal(p.info(1).totalEarned,40);
 assert.equal(history.filter(x=>x[1]==='Бонус помощника').length,4);
 now=start+48*3600000-1;assert.equal(p.price(3,30),24);
 now=start+48*3600000;assert.equal(p.price(3,30),30);
 assert.throws(()=>p.redeem(3,'POLARKA'),e=>e.status===409);
 db.close()
});
test('HTTP permissions: late registration, admin key, concurrent activation',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fg-promo-'));
 const key='test-promo-admin-key-not-production-1234',ownerPassword='owner-promo-test-password';
 const child=spawn(process.execPath,['server.js'],{env:{...process.env,NODE_ENV:'test',PORT:'0',DATA_DIR:dir,ADMIN_NICK:'Owner_1',ADMIN_PASSWORD:ownerPassword,ADMIN_KEY:key,TELEGRAM_STARS_ENABLED:'0'},stdio:['ignore','pipe','inherit']});
 try{
 const port=await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('startup timeout')),6000);child.stdout.on('data',x=>{let m=String(x).match(/listening on (\d+)/);if(m){clearTimeout(t);resolve(m[1])}});child.on('exit',()=>{clearTimeout(t);reject(Error('server exited'))})});
 const client=()=>{const jar=new Map();return async(url,body)=>{const response=await fetch('http://localhost:'+port+url,{method:body===undefined?'GET':'POST',redirect:'manual',headers:{Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),'Content-Type':'application/json','X-FunGrade':'1'},body:body===undefined?undefined:JSON.stringify(body)});for(const c of response.headers.getSetCookie()){const [k,v]=c.split(';')[0].split('=');if(v)jar.set(k,v);else jar.delete(k)}return {status:response.status,location:response.headers.get('location'),data:url.startsWith('/admin')?await response.text():await response.json()}}};
 const owner=client(),helper=client(),player=client(),anonymous=client();
 assert.equal((await anonymous('/api/promos/redeem',{code:'TESTCODE'})).status,401);
 const redirected=await anonymous('/admin');assert.equal(redirected.status,303);assert.equal(redirected.location,'/?admin=1');
 assert.equal((await helper('/api/register',{nick:'VH4KA1',password:'helper-test-password',anarchy:'Анархия 1'})).data.user.promoHelper,false);
 assert.equal((await helper('/api/promos/create',{code:'TESTCODE'})).status,403);
 assert.equal((await player('/api/register',{nick:'Player_1',password:'player-test-password',anarchy:'Анархия 1'})).status,201);
 assert.equal((await owner('/api/login',{nick:'Owner_1',password:ownerPassword})).status,200);
 const adminPage=await owner('/admin');assert.equal(adminPage.status,200);assert.match(adminPage.data,/<body class="admin-view">/);assert.match(adminPage.data,/id="adminUsers"/);
 const forbidden=await player('/admin');assert.equal(forbidden.status,403);assert.doesNotMatch(forbidden.data,/id="adminUsers"/);
 assert.equal((await owner('/api/admin/promo-helper',{enabled:true,key:'wrong'})).status,403);
 assert.equal((await helper('/api/admin/promo-helper',{enabled:true,key})).status,403);
 assert.equal((await owner('/api/admin/promo-helper',{enabled:true,key})).status,200);
 let h=(await helper('/api/me')).data.user;assert.equal(h.promoHelper,true);assert.equal(h.admin,false);assert.equal((await helper('/admin')).status,403);
 assert.equal((await helper('/api/promos/create',{code:'TESTCODE'})).status,200);
 assert.equal((await helper('/api/promos/create',{code:'OTHER'})).status,409);
 assert.equal((await helper('/api/promos/redeem',{code:'TESTCODE'})).status,403);
 const replies=await Promise.all([player('/api/promos/redeem',{code:'testcode'}),player('/api/promos/redeem',{code:'TESTCODE'})]);
 assert.deepEqual(replies.map(x=>x.status).sort(),[200,409]);
 assert.equal((await player('/api/me')).data.user.coins,10);assert.equal((await helper('/api/me')).data.user.coins,10);
 assert.equal((await helper('/api/promos/helper')).data.count,1);
 assert.equal((await player('/api/promos/helper')).status,403);
 assert.equal((await anonymous('/api/admin/users',{key})).status,401);
 assert.equal((await player('/api/admin/users',{key})).status,403);
 assert.equal((await helper('/api/admin/users',{key})).status,403);
 assert.equal((await owner('/api/admin/users',{key:'wrong'})).status,403);
 const all=await owner('/api/admin/users',{key});assert.equal(all.status,200);assert.equal(all.data.total,3);assert.equal(all.data.matched,3);
 assert.equal(all.data.users.find(x=>x.nick==='VH4KA1').role,'helper');
 assert.equal(all.data.users.find(x=>x.nick==='Player_1').coins,10);
 for(const row of all.data.users)assert.deepEqual(Object.keys(row).sort(),['coins','nick','role']);
 const search=await owner('/api/admin/users',{key,query:'vh4'});assert.equal(search.data.matched,1);assert.equal(search.data.users[0].nick,'VH4KA1');
 const fixture=new DatabaseSync(path.join(dir,'fungrade-v2.sqlite'));const add=fixture.prepare('INSERT INTO users(nick,hash,anarchy) VALUES(?,?,?)');
 for(let i=0;i<30;i++)add.run('ListUser_'+i,'test-hash','Test');fixture.close();
 const page1=await owner('/api/admin/users',{key,query:'ListUser_',page:1});const page2=await owner('/api/admin/users',{key,query:'ListUser_',page:2});
 assert.equal(page1.data.total,33);assert.equal(page1.data.matched,30);assert.equal(page1.data.users.length,25);assert.equal(page2.data.users.length,5);assert.equal(page2.data.pages,2);assert.equal(new Set([...page1.data.users,...page2.data.users].map(x=>x.nick)).size,30);

 const discounted=await player('/api/promos/redeem',{code:'Polarka'});
 assert.equal(discounted.status,200);assert.equal(discounted.data.discount,20);
 assert.equal(discounted.data.user.discountUntil,discounted.data.discountUntil);
 assert.equal((await player('/api/promos/redeem',{code:'POLARKA'})).status,409);
 assert.equal((await owner('/api/admin/grant',{key,nick:'Player_1',amount:100})).status,200);
 for(const [caseId,left] of [['starter',102],['warrior',82],['legend',42]]){
  const opened=await player('/api/case/open',{caseId});assert.equal(opened.status,200);assert.equal(opened.data.user.coins,left);
 }
 const treasure=await player('/api/treasure/start',{});assert.equal(treasure.status,200);assert.equal(treasure.data.user.coins,18);
 const ordinary=await helper('/api/case/open',{caseId:'starter'});assert.equal(ordinary.status,200);assert.equal(ordinary.data.user.coins,0);
 // A verified paid item now shares ordinary inventory and bulk sale routes.
 const paidDb=new DatabaseSync(path.join(dir,'fungrade-v2.sqlite'));
 const buyer=paidDb.prepare("SELECT id FROM users WHERE nick='Player_1'").get().id;
 paidDb.prepare("INSERT INTO collectible_orders(id,user_id,item_id,item_name,icon,stars,status,charge_id,created_at,updated_at) VALUES('paid-fixture',?,'golden_apple','Apple','A',2,'paid','charge-fixture',1,1)").run(buyer);
 const paidId=Number(paidDb.prepare("INSERT INTO inventory(user_id,item_id) VALUES(?,'golden_apple')").run(buyer).lastInsertRowid);
 paidDb.prepare("INSERT INTO collectible_inventory_grants VALUES('paid-fixture',?)").run(paidId);
 const normalId=Number(paidDb.prepare("INSERT INTO inventory(user_id,item_id) VALUES(?,'golden_apple')").run(buyer).lastInsertRowid);
 paidDb.close();
 const listed=await player('/api/inventory');assert.equal(listed.data.items.find(x=>x.id===paidId).paid,1);
 const forbiddenRemoval=await owner('/api/admin/remove-items',{key,nick:'Player_1',inventoryIds:[paidId],reason:'test'});assert.equal(forbiddenRemoval.status,409);
 const sold=await player('/api/sell',{inventoryIds:[paidId,normalId]});assert.equal(sold.status,200);assert.equal(sold.data.total,2);
 assert.equal((await player('/api/me')).data.user.coins,20);

 assert.equal((await owner('/api/admin/promo-helper',{enabled:false,key})).status,200);
 assert.equal((await helper('/api/me')).data.user.promoHelper,false);
 await owner('/api/logout',{});assert.equal((await owner('/admin')).status,303);
 }finally{child.kill();fs.rmSync(dir,{recursive:true,force:true})}
});
