'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {isIP}=require('node:net');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
try { process.loadEnvFile(); } catch(e) { if(e.code !== 'ENOENT') throw e; }
const prod = process.env.NODE_ENV === 'production';
const origin = process.env.APP_ORIGIN;
if(prod && (!origin || !/^https:\/\/[^/]+$/.test(origin))) throw Error('APP_ORIGIN must be an HTTPS origin in production');
const dir = process.env.DATA_DIR || path.join(__dirname,'data');
fs.mkdirSync(dir,{recursive:true,mode:0o700});
const db = new DatabaseSync(path.join(dir,'fungrade-v2.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,nick TEXT UNIQUE COLLATE NOCASE NOT NULL,hash TEXT NOT NULL,anarchy TEXT NOT NULL,coins INTEGER NOT NULL DEFAULT 0 CHECK(coins>=0),welcome_used INTEGER NOT NULL DEFAULT 0 CHECK(welcome_used IN (0,1)));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id),item_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS requests(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id),nick TEXT NOT NULL,anarchy TEXT NOT NULL,items TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id),action TEXT NOT NULL,detail TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='welcome_used')) db.exec('ALTER TABLE users ADD COLUMN welcome_used INTEGER NOT NULL DEFAULT 0');
const WELCOME_INTERVAL=48*60*60*1000;
if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='welcome_next_at')){
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec('ALTER TABLE users ADD COLUMN welcome_next_at INTEGER NOT NULL DEFAULT 0');
  db.prepare("UPDATE users SET welcome_next_at=COALESCE((SELECT MAX(unixepoch(created_at))*1000 FROM history WHERE user_id=users.id AND action='Бесплатный сундук'),?)+? WHERE welcome_used=1").run(Date.now(),WELCOME_INTERVAL);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='owner')) db.exec('ALTER TABLE users ADD COLUMN owner INTEGER NOT NULL DEFAULT 0 CHECK(owner IN (0,1))');
db.exec(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS registrations(user_id INTEGER PRIMARY KEY REFERENCES users(id),network TEXT NOT NULL,device TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS registrations_network ON registrations(network);
CREATE INDEX IF NOT EXISTS registrations_device ON registrations(device);
CREATE TABLE IF NOT EXISTS upgrade_quotes(user_id INTEGER PRIMARY KEY REFERENCES users(id),token TEXT NOT NULL,penalty INTEGER NOT NULL CHECK(penalty BETWEEN 6 AND 15));
CREATE TABLE IF NOT EXISTS treasure_rounds(user_id INTEGER PRIMARY KEY REFERENCES users(id),round_id TEXT NOT NULL,chests TEXT NOT NULL,opened TEXT NOT NULL,attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 7),found INTEGER NOT NULL CHECK(found BETWEEN 0 AND 5),finished INTEGER NOT NULL CHECK(finished IN (0,1)));`);
db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run('registration_secret',crypto.randomBytes(32).toString('hex'));
const registrationSecret=db.prepare('SELECT value FROM settings WHERE key=?').get('registration_secret').value;
const fingerprint=(type,value)=>crypto.createHmac('sha256',registrationSecret).update(type+':'+value).digest('hex');
const adminNick=(process.env.ADMIN_NICK||'').toLowerCase();
const adminKey=process.env.ADMIN_KEY||'';
const adminEnabled=!!adminNick&&/^[a-z0-9_]{3,16}$/.test(adminNick)&&adminKey.length>=32;
const normalizeIP=x=>String(x||'').replace(/^::ffff:/i,'');
const trustedProxy=normalizeIP(process.env.TRUSTED_PROXY_IP);
if(trustedProxy&&!isIP(trustedProxy))throw Error('TRUSTED_PROXY_IP must be one exact proxy IP');
function clientIP(req){
 // Railway public HTTP edge overwrites X-Real-IP. Enable ONLY for an isolated
 // environment with no untrusted private services or public TCP proxy.
 if(prod && process.env.RAILWAY_EDGE_IP==='1'){
  const edgeIP=normalizeIP(req.headers['x-real-ip']);
  if(!isIP(edgeIP))throw fail(403,'Невозможно определить сетевой адрес.');
  return edgeIP;
 }
 const socketIP=normalizeIP(req.socket.remoteAddress);
 if(!trustedProxy||socketIP!==trustedProxy)return socketIP;
 const forwarded=normalizeIP(String(req.headers['x-forwarded-for']||'').split(',').at(-1).trim());
 if(!isIP(forwarded))throw fail(403,'Невозможно определить сетевой адрес.');
 return forwarded;
}
const scrypt = promisify(crypto.scrypt);
const tokenHash = t=>crypto.createHash('sha256').update(t).digest('hex');
async function hashPassword(p,salt=crypto.randomBytes(16).toString('hex')) { return salt+':'+(await scrypt(p,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024})).toString('hex'); }
async function verify(p,h) {const calculated=await hashPassword(p,h.split(':')[0]);return crypto.timingSafeEqual(Buffer.from(calculated),Buffer.from(h));}
// Retain existing IDs so previously owned items remain valid at their new prices.
const catalog=[
{id:'golden_apple',name:'Зачарованное золотое яблоко (Комовское)',rarity:'Обычный',value:1,icon:'🍏'},
{id:'beast_sphere',name:'Сфера Бестии',rarity:'Редкий',value:5,icon:'🟢'},
{id:'chaos',name:'Хаоска',rarity:'Редкий',value:7,icon:'🌀'},
{id:'ares_sphere',name:'Сфера Ареса',rarity:'Редкий',value:10,icon:'🔴'},
{id:'sleeping_potion',name:'Снотворное',rarity:'Редкий',value:12,icon:'🧪'},
{id:'rage_talisman',name:'Талисман Ярости',rarity:'Редкий',value:12,icon:'🔥'},
{id:'hydra_sphere',name:'Сфера Гидры',rarity:'Редкий',value:14,icon:'🔵'},
{id:'netherite_set_z5',name:'Фулл Нерка З5 (без меча)',rarity:'Эпический',value:16,icon:'🛡️'},
{id:'airdrop',name:'Аирдроп',rarity:'Эпический',value:21,icon:'📦'},
{id:'crusher_pickaxe',name:'Кирка Круша',rarity:'Эпический',value:26,icon:'⛏️'},
{id:'crusher_sword',name:'Меч Крушителя',rarity:'Эпический',value:32,icon:'⚔️'},
{id:'damager',name:'Дамагер',rarity:'Эпический',value:32,icon:'💥'},
{id:'divine_touch',name:'Божье Касание',rarity:'Эпический',value:33,icon:'✨'},
{id:'crusher_set',name:'Фулл Сет Круша (без меча)',rarity:'Эпический',value:34,icon:'🛡️'},
{id:'crusher_mace',name:'Булава Крушителя',rarity:'Эпический',value:37,icon:'🔨'},
{id:'chunk_loader_3x3',name:'Прогрузчик чанков 3х3',rarity:'Эпический',value:39,icon:'🧱'},
{id:'spawner_100',name:'Спавнер 100%',rarity:'Легендарный',value:57,icon:'🕸️'},
{id:'punisher_talisman',name:'Талисман Карателя',rarity:'Легендарный',value:179,icon:'⚔️'},
{id:'crusher_talisman',name:'Талисман Крушителя',rarity:'Легендарный',value:197,icon:'🔱'},
{id:'satyr_sphere',name:'Сфера Сатира',rarity:'Эпический',value:420,icon:'🟣'},
{id:'titan_sphere',name:'Сфера Титана',rarity:'Эпический',value:480,icon:'🔮'}];
const cases=[{id:'starter',name:'Кейс новичка',price:10,desc:'Стартовый набор предметов',boost:1},{id:'warrior',name:'Кейс воина',price:25,desc:'Больше шансов на редкие трофеи',boost:1.5},{id:'legend',name:'Легендарный кейс',price:50,desc:'Шанс на самые ценные предметы',boost:2}];
// Legacy kom_apple inventory rows resolve to the same canonical apple.
const itemById=id=>catalog.find(x=>x.id===(id==='kom_apple'?'golden_apple':id));
// More expensive items get lower weights in every paid case; premium cases flatten the distribution.
const weighted=box=>catalog.map(x=>({...x,weight:Math.max(1,Math.round(10000/x.value**(1/box.boost)))}));
const welcomeRewards=[{quantity:1,weight:60},{quantity:2,weight:30},{quantity:3,weight:10}].map(({quantity,weight})=>({...itemById('golden_apple'),quantity,weight,value:quantity,name:itemById('golden_apple').name+' ×'+quantity}));
function distribution(items){return {items,total:items.reduce((sum,x)=>sum+x.weight,0)};}
function pick(items){const d=distribution(items);let n=crypto.randomInt(d.total);return d.items.find(x=>(n-=x.weight)<0);}
function odds(items){const d=distribution(items);return d.items.map(({id,name,value,rarity,icon,weight,quantity})=>({id,name,value,rarity,icon,weight,quantity,chance:weight/d.total*100}));}
const LOSS_REWARD_THRESHOLD=30;
if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='loss_remainder'))db.exec('ALTER TABLE users ADD COLUMN loss_remainder INTEGER NOT NULL DEFAULT 0 CHECK(loss_remainder>=0 AND loss_remainder<30)');
const getUser=id=>{const u=db.prepare('SELECT id,nick,anarchy,coins,welcome_used,welcome_next_at,loss_remainder,owner FROM users WHERE id=?').get(id);if(!u)return null;const {owner,...profile}=u;return {...profile,discountUntil:promos.discountUntil(id),promoHelper:promos.isHelper(id),promoAssigned:owner===1&&promos.hasHelper(),welcome_used:Number(u.welcome_next_at>Date.now()),server_now:Date.now(),admin:adminEnabled&&owner===1&&u.nick.toLowerCase()===adminNick};};
const addItem=(id,item)=>db.prepare('INSERT INTO inventory(user_id,item_id) VALUES(?,?)').run(id,item.id);
const log=(id,a,d)=>db.prepare('INSERT INTO history(user_id,action,detail) VALUES(?,?,?)').run(id,a,d);
function inventory(id){return db.prepare("SELECT i.id,i.item_id,(g.order_id IS NOT NULL) paid FROM inventory i LEFT JOIN collectible_inventory_grants g ON g.inventory_id=i.id LEFT JOIN collectible_orders o ON o.id=g.order_id WHERE i.user_id=? AND (o.status IS NULL OR o.status='paid') ORDER BY i.id DESC").all(id).map(x=>{const item=itemById(x.item_id);return {...x,item_id:item.id,item_name:item.name,rarity:item.rarity,value:item.value,icon:item.icon}});}
function upgradeQuote(uid){
 let q=db.prepare('SELECT token,penalty FROM upgrade_quotes WHERE user_id=?').get(uid);
 if(!q){q={token:crypto.randomBytes(16).toString('hex'),penalty:crypto.randomInt(6,16)};db.prepare('INSERT INTO upgrade_quotes VALUES(?,?,?)').run(uid,q.token,q.penalty);}
 return q;
}
function upgradeBasis(source,target,penalty){return Math.max(3,Math.min(75,Math.floor(source.value/target.value*75)))*(100-penalty);}
function upgradePreview(uid,items){
 const q=upgradeQuote(uid),chances={};
 for(const id of new Set(items.map(x=>x.item_id))){
  const source=itemById(id);chances[id]={};
  for(const target of catalog)if(target.value>source.value)chances[id][target.id]=upgradeBasis(source,target,q.penalty)/100;
 }
 const coinChances={};for(let base=3;base<=75;base++)coinChances[base]=base*(100-q.penalty)/100;
 return {token:q.token,chances,coinChances};
}
const TREASURE_COST=30,TREASURE_REWARD=15,TREASURE_SIZE=64,TREASURE_CHESTS=5,TREASURE_ATTEMPTS=7;
function treasureRow(uid){return db.prepare('SELECT * FROM treasure_rounds WHERE user_id=?').get(uid)}
function treasurePublic(row){
 if(!row)return null;
 const opened=JSON.parse(row.opened);
 return {id:row.round_id,attempts:row.attempts,found:row.found,earned:row.found*TREASURE_REWARD,finished:!!row.finished,opened,...(row.finished?{remainingChests:JSON.parse(row.chests)}:{})};
}
function pickCells(pool,count){
 const chosen=[];for(let i=0;i<count;i++){const ix=crypto.randomInt(pool.length);chosen.push(pool.splice(ix,1)[0])}return chosen;
}
function tx(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
const lifetime=7*86400000;
const cookieName=prod?'__Host-fg':'fg';
function setCookie(res,name,t,age){const previous=res.getHeader('Set-Cookie')||[];res.setHeader('Set-Cookie',[...previous,`${name}=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${prod?'; Secure':''}`]);}
function cookie(res,t,age=604800){setCookie(res,cookieName,t,age);}
const deviceCookieName=prod?'__Host-fg-device':'fg-device';
function device(req,res){
 const value=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(deviceCookieName+'='))?.split('=')[1];
 if(value&&/^[a-f0-9]{64}$/.test(value))return fingerprint('device',value);
 const id=crypto.randomBytes(32).toString('hex');
 setCookie(res,deviceCookieName,id,31536000);
 return fingerprint('device',id);
}
function session(req){const value=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.split('=')[1];return value&&/^[a-f0-9]{64}$/.test(value)?tokenHash(value):null;}
function login(res,id,old){const t=crypto.randomBytes(32).toString('hex');tx(()=>{if(old)db.prepare('DELETE FROM sessions WHERE token=?').run(old);db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(tokenHash(t),id,Date.now()+lifetime);});cookie(res,t);}
const limits=new Map();
function limit(key,max,window){const now=Date.now();let entry=limits.get(key);if(!entry||entry.until<now)limits.set(key,entry={n:0,until:now+window});if(++entry.n>max)throw fail(429,'Слишком много запросов. Попробуй позже.');}
setInterval(()=>{for(const [k,v] of limits)if(v.until<Date.now())limits.delete(k)},60000).unref();
function fail(status,message){return Object.assign(Error(message),{status});}
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail(415,'Нужен JSON.');let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>16000)throw fail(413,'Запрос слишком большой.');}try{const o=JSON.parse(data);if(!o||typeof o!=='object'||Array.isArray(o))throw Error();return o;}catch{throw fail(400,'Некорректный запрос.');}}
function text(x){return typeof x==='string'?x.trim():'';}
function validAnarchy(x){return x.length>=2&&x.length<=40&&!/[\x00-\x1f]/.test(x);}
const dummyHash='00000000000000000000000000000000:'+ '0'.repeat(128);
const assets={'/':['index.html','text/html; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/chest-silver.webp':['chest-silver.webp','image/webp'],'/chest-teal.webp':['chest-teal.webp','image/webp'],'/chest-gold.webp':['chest-gold.webp','image/webp'],'/chest-silver-cover.webp':['chest-silver-cover.webp','image/webp'],'/chest-teal-cover.webp':['chest-teal-cover.webp','image/webp'],'/chest-gold-cover.webp':['chest-gold-cover.webp','image/webp']};
const stars=require('./stars')({db,catalog,tx,log,fail,origin});
const promos=require('./promos')({db,tx,log,fail});
const server=http.createServer(async(req,res)=>{
res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');if(prod)res.setHeader('Strict-Transport-Security','max-age=31536000');
try{
const url=new URL(req.url,'http://localhost').pathname;
if(req.method==='GET'&&assets[url]){const [file,mime]=assets[url];res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'});return res.end(fs.readFileSync(path.join(__dirname,'public',file)));}
if(req.method==='GET'&&(url==='/admin'||url==='/admin/')){
 const auth=session(req),id=auth?db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(auth,Date.now())?.user_id:null;
 if(!id){res.writeHead(303,{'Location':'/?admin=1','Cache-Control':'no-store'});return res.end();}
 if(!getUser(id)?.admin){
  res.writeHead(403,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
  return res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FunGrade — Нет доступа</title><link rel="stylesheet" href="/style.css"></head><body><main><section class="section"><div class="panel"><h1>Нет доступа</h1><p>Админ-панель доступна только владельцу.</p><a class="btn primary" href="/">Вернуться в FunGrade</a></div></section></main></body></html>');
 }
 if(url==='/admin/'){res.writeHead(303,{'Location':'/admin','Cache-Control':'no-store'});return res.end();}
 const html=fs.readFileSync(path.join(__dirname,'public','index.html'),'utf8').replace('<body>','<body class="admin-view">').replace('<title>FunGrade — Minecraft Upgrade</title>','<title>FunGrade — Панель владельца</title>');
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(html);
}
if(!url.startsWith('/api/'))throw fail(404,'Страница не найдена.');
if(url==='/api/telegram/stars'){if(req.method!=='POST'||!stars.verify(req.headers['x-telegram-bot-api-secret-token']))throw fail(403,'Нет доступа.');await stars.update(await body(req));return send(res,200,{ok:true});}
const tok=session(req), uid=tok?db.prepare('SELECT user_id FROM sessions WHERE token=? AND expires>?').get(tok,Date.now())?.user_id:null;
if(req.method==='GET'){
if(url==='/api/me'){device(req,res);return send(res,200,{user:uid?getUser(uid):null});}
if(url==='/api/catalog')return send(res,200,{catalog,cases:cases.map(b=>({...b,odds:odds(weighted(b))})),welcomeOdds:odds(welcomeRewards)});
if(url==='/api/promos/helper'){if(!uid)throw fail(401,'Сначала войди.');return send(res,200,promos.info(uid));}
if(url==='/api/collectibles'){if(!uid)throw fail(401,'Сначала войди.');return send(res,200,{available:stars.available(),offers:stars.offers(),items:stars.list(uid)});}
if(url==='/api/treasure'){if(!uid)throw fail(401,'Сначала войди.');return send(res,200,{round:treasurePublic(treasureRow(uid))});}
if(url==='/api/inventory'){if(!uid)throw fail(401,'Сначала войди.');const items=inventory(uid);return send(res,200,{items,upgrade:upgradePreview(uid,items),history:db.prepare('SELECT action,detail,created_at FROM history WHERE user_id=? ORDER BY id DESC LIMIT 15').all(uid),requests:db.prepare('SELECT id,items,anarchy,created_at FROM requests WHERE user_id=? ORDER BY id DESC LIMIT 20').all(uid)});}
throw fail(404,'Не найдено.');}
if(req.method!=='POST')throw fail(405,'Метод недоступен.');
// Non-simple request header blocks cross-origin forms; no CORS is enabled.
if(req.headers['x-fungrade']!=='1'||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==(origin||`http://${req.headers.host}`)))throw fail(403,'Запрос отклонён.');
const data=await body(req);
if(url==='/api/register'||url==='/api/login'){
const ip=clientIP(req);limit('auth:'+ip,12,15*60000);
const nick=text(data.nick), password=typeof data.password==='string'?data.password:'', anarchy=text(data.anarchy);
if(!/^[A-Za-z0-9_]{3,16}$/.test(nick)||password.length<10||password.length>128)throw fail(400,'Ник: 3–16 латинских символов, цифр или _. Пароль: 10–128 символов.');
if(url==='/api/register'){
if(uid)throw fail(409,'Сначала выйди из текущего аккаунта.');
if(nick.toLowerCase()===adminNick)throw fail(409,'Ник недоступен для регистрации.');
if(!validAnarchy(anarchy))throw fail(400,'Укажи анархию (2–40 символов).');
const network=fingerprint('network',ip),browser=device(req,res);
const checkLimit=()=>{if(db.prepare('SELECT COUNT(*) n FROM registrations WHERE network=?').get(network).n>=2||db.prepare('SELECT COUNT(*) n FROM registrations WHERE device=?').get(browser).n>=2)throw fail(403,'Лимит: не более двух новых аккаунтов с одного браузера или сетевого адреса.');};
checkLimit();
const hash=await hashPassword(password);let id;try{id=tx(()=>{checkLimit();const newId=db.prepare('INSERT INTO users(nick,hash,anarchy,coins) VALUES(?,?,?,0)').run(nick,hash,anarchy).lastInsertRowid;db.prepare('INSERT INTO registrations VALUES(?,?,?)').run(newId,network,browser);return newId;});}catch(e){if(String(e.message).includes('UNIQUE'))throw fail(409,'Ник занят.');throw e;}login(res,id,tok);return send(res,201,{user:getUser(id)});}
const u=db.prepare('SELECT id,hash FROM users WHERE nick=?').get(nick);if(!(await verify(password,u?.hash||dummyHash))||!u)throw fail(401,'Неверный ник или пароль.');login(res,u.id,tok);return send(res,200,{user:getUser(u.id)});
}
if(!uid)throw fail(401,'Сначала войди в аккаунт.');limit('user:'+uid,40,60000);
if(url==='/api/promos/create'){limit('promo-create:'+uid,5,60000);return send(res,200,promos.create(uid,data.code));}
if(url==='/api/promos/redeem'){limit('promo-redeem:'+uid,10,60000);const result=promos.redeem(uid,data.code);return send(res,200,{...result,user:getUser(uid)});}
if(url==='/api/admin/users'){
 limit('admin:'+uid,10,60000);
 const key=typeof data.key==='string'?data.key:'';
 if(!getUser(uid).admin||!crypto.timingSafeEqual(Buffer.from(tokenHash(key)),Buffer.from(tokenHash(adminKey))))throw fail(403,'Нет доступа.');
 const q=text(data.query);
 if(q.length>16||!/^[A-Za-z0-9_]*$/.test(q))throw fail(400,'Поиск по Minecraft нику: до 16 букв, цифр или _.');
 const requested=data.page??1;
 if(!Number.isSafeInteger(requested)||requested<1||requested>1000000)throw fail(400,'Некорректная страница.');
 const total=db.prepare('SELECT COUNT(*) n FROM users').get().n;
 const matched=db.prepare("SELECT COUNT(*) n FROM users WHERE instr(lower(nick),lower(?))>0 OR ?=''").get(q,q).n;
 const pageSize=25,pages=Math.max(1,Math.ceil(matched/pageSize)),page=Math.min(requested,pages);
 const rows=db.prepare("SELECT id,nick,coins,owner FROM users WHERE instr(lower(nick),lower(?))>0 OR ?='' ORDER BY nick COLLATE NOCASE LIMIT ? OFFSET ?").all(q,q,pageSize,(page-1)*pageSize);
 const users=rows.map(r=>({nick:r.nick,coins:r.coins,role:r.owner===1?'owner':promos.isHelper(r.id)?'helper':'player'}));
 return send(res,200,{users,total,matched,page,pages});
}
if(url==='/api/admin/promo-helper'){limit('admin:'+uid,10,60000);const key=typeof data.key==='string'?data.key:'';if(!getUser(uid).admin||!crypto.timingSafeEqual(Buffer.from(tokenHash(key)),Buffer.from(tokenHash(adminKey))))throw fail(403,'Нет доступа.');return send(res,200,promos.assign(uid,data.enabled));}
if(url==='/api/collectibles/order'){limit('orders:'+uid,5,60000);return send(res,200,await stars.create(uid,data.itemId,data.accepted));}
if(url==='/api/treasure/start'){
 const round=tx(()=>{
  const old=treasureRow(uid);if(old&&!old.finished)throw fail(409,'Сначала закончи текущий раунд.');
  const cost=promos.price(uid,TREASURE_COST);
  if(!db.prepare('UPDATE users SET coins=coins-? WHERE id=? AND coins>=?').run(cost,uid,cost).changes)throw fail(400,'Недостаточно FunCoin.');
  const id=crypto.randomBytes(16).toString('hex'),chests=pickCells(Array.from({length:TREASURE_SIZE},(_,i)=>i),TREASURE_CHESTS);
  db.prepare('INSERT INTO treasure_rounds VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET round_id=excluded.round_id,chests=excluded.chests,opened=excluded.opened,attempts=excluded.attempts,found=excluded.found,finished=excluded.finished').run(uid,id,JSON.stringify(chests),'[]',TREASURE_ATTEMPTS,0,0);
  log(uid,'Поиск сундуков','Начало раунда: -'+cost+' FC');return treasurePublic(treasureRow(uid));
 });return send(res,200,{round,user:getUser(uid)});
}
if(url==='/api/treasure/open'){
 const cell=data.cell;if(!Number.isSafeInteger(cell)||cell<0||cell>=TREASURE_SIZE)throw fail(400,'Некорректная клетка.');
 const result=tx(()=>{
  const row=treasureRow(uid);if(!row||row.finished||typeof data.roundId!=='string'||row.round_id!==data.roundId)throw fail(409,'Раунд изменился или завершён.');
  const opened=JSON.parse(row.opened),chests=JSON.parse(row.chests);
  if(opened.some(x=>x.cell===cell))throw fail(409,'Эта клетка уже открыта.');
  const hit=chests.includes(cell),found=row.found+Number(hit),attempts=row.attempts-Number(!hit),finished=found===TREASURE_CHESTS||attempts===0;
  opened.push({cell,kind:hit?'chest':'bomb'});
  const remaining=chests.filter(x=>x!==cell);
  if(hit)db.prepare('UPDATE users SET coins=coins+? WHERE id=?').run(TREASURE_REWARD,uid);
  // Resolve the chosen cell against its previously stored location first. Move only unopened chests afterwards.
  const clicked=new Set(opened.map(x=>x.cell)),hidden=new Set(remaining);
  const bombs=Array.from({length:TREASURE_SIZE},(_,i)=>i).filter(i=>!clicked.has(i)&&!hidden.has(i));
  const nextChests=finished?remaining:pickCells(bombs,remaining.length);
  db.prepare('UPDATE treasure_rounds SET chests=?,opened=?,attempts=?,found=?,finished=? WHERE user_id=?').run(JSON.stringify(nextChests),JSON.stringify(opened),attempts,found,Number(finished),uid);
  if(finished)log(uid,'Поиск сундуков','Сундуки: '+found+'/5 · Награда '+found*TREASURE_REWARD+' FC · Итог '+(found*TREASURE_REWARD-TREASURE_COST)+' FC');
  return {round:treasurePublic(treasureRow(uid)),hit};
 });return send(res,200,{...result,user:getUser(uid)});
}
if(url==='/api/logout'){db.prepare('DELETE FROM sessions WHERE token=?').run(tok);cookie(res,'',0);return send(res,200,{ok:true});}
if(url==='/api/profile'){const a=text(data.anarchy);if(!validAnarchy(a))throw fail(400,'Укажи анархию (2–40 символов).');db.prepare('UPDATE users SET anarchy=? WHERE id=?').run(a,uid);return send(res,200,{user:getUser(uid)});}
if(url==='/api/welcome'){const item=tx(()=>{const now=Date.now();if(!db.prepare('UPDATE users SET welcome_used=1,welcome_next_at=? WHERE id=? AND welcome_next_at<=?').run(now+WELCOME_INTERVAL,uid,now).changes)throw fail(400,'Бесплатный сундук пока недоступен.');const x=pick(welcomeRewards);for(let i=0;i<x.quantity;i++)addItem(uid,itemById('golden_apple'));log(uid,'Бесплатный сундук',x.name);return x;});return send(res,200,{user:getUser(uid),item});}
if(url==='/api/admin/inventory'||url==='/api/admin/remove-items'||url==='/api/admin/refund-collectible'){
 limit('admin:'+uid,10,60000);
 const key=typeof data.key==='string'?data.key:'',u=getUser(uid);
 if(!u.admin||!crypto.timingSafeEqual(Buffer.from(tokenHash(key)),Buffer.from(tokenHash(adminKey))))throw fail(403,'Нет доступа.');
 const nick=text(data.nick);if(!/^[A-Za-z0-9_]{3,16}$/.test(nick))throw fail(400,'Введи Minecraft ник.');
 const target=db.prepare('SELECT id,nick FROM users WHERE nick=?').get(nick);if(!target)throw fail(404,'Игрок не найден.');
 if(url==='/api/admin/inventory')return send(res,200,{nick:target.nick,items:inventory(target.id),collectibles:stars.list(target.id,true)});
 if(url==='/api/admin/refund-collectible'){const collectibles=await stars.revoke(uid,target.id,String(data.orderId||''),text(data.reason));return send(res,200,{ok:true,nick:target.nick,items:inventory(target.id),collectibles});}
 const raw=Array.isArray(data.inventoryIds)?data.inventoryIds:[],ids=[...new Set(raw)];
 if(!ids.length||ids.length>100||ids.some(x=>!Number.isSafeInteger(x)||x<1))throw fail(400,'Выбери от 1 до 100 предметов.');
 const reason=text(data.reason);if(reason.length>200)throw fail(400,'Причина: не более 200 символов.');
 const removed=tx(()=>{
  const items=inventory(target.id).filter(x=>ids.includes(x.id));
  if(items.length!==ids.length)throw fail(409,'Инвентарь изменился. Найди игрока заново.');
  if(items.some(x=>x.paid))throw fail(409,'Оплаченный предмет можно отозвать через раздел возврата Stars.');
  for(const id of ids)db.prepare('DELETE FROM inventory WHERE user_id=? AND id=?').run(target.id,id);
  const names=items.map(x=>x.item_name+' (#'+x.id+')').join(', '),detail=names+(reason?' · Причина: '+reason:'');
  log(target.id,'Удаление владельцем',detail);log(uid,'Админ-удаление',target.nick+': '+detail);
  return items.length;
 });
 return send(res,200,{ok:true,nick:target.nick,removed,items:inventory(target.id),collectibles:stars.list(target.id,true)});
}
if(url==='/api/admin/grant'){limit('admin:'+uid,10,60000);const key=typeof data.key==='string'?data.key:'';const u=getUser(uid);if(!u.admin||!crypto.timingSafeEqual(Buffer.from(tokenHash(key)),Buffer.from(tokenHash(adminKey))))throw fail(403,'Нет доступа.');const amount=Number(data.amount),nick=text(data.nick);if(!Number.isSafeInteger(amount)||amount<1||amount>1000000||!/^[A-Za-z0-9_]{3,16}$/.test(nick))throw fail(400,'Введи ник и целое число от 1 до 1000000.');const target=db.prepare('SELECT id FROM users WHERE nick=?').get(nick);if(!target)throw fail(404,'Игрок не найден.');tx(()=>{db.prepare('UPDATE users SET coins=coins+? WHERE id=?').run(amount,target.id);log(target.id,'Начисление владельцем','+'+amount+' FC');log(uid,'Админ-начисление',nick+': +'+amount+' FC');});return send(res,200,{ok:true,coins:getUser(target.id).coins});}
if(url==='/api/case/open'){const box=cases.find(x=>x.id===data.caseId);if(!box)throw fail(400,'Неизвестный кейс.');const item=tx(()=>{const cost=promos.price(uid,box.price);if(!db.prepare('UPDATE users SET coins=coins-? WHERE id=? AND coins>=?').run(cost,uid,cost).changes)throw fail(400,'Недостаточно FunCoin.');const x=pick(weighted(box));addItem(uid,x);log(uid,'Кейс',box.name+': '+x.name);return x;});return send(res,200,{user:getUser(uid),item});}
if(url==='/api/upgrade'){
 const id=Number(data.inventoryId),target=itemById(data.targetId),coins=data.mode==='coins',amount=data.amount;
 if(data.mode!==undefined&&!['coins','item'].includes(data.mode))throw fail(400,'Неизвестный режим.');
 const result=tx(()=>{
  const owned=coins?(Number.isSafeInteger(amount)&&amount>0?{value:amount,item_name:amount+' FC'}:null):inventory(uid).find(x=>x.id===id);
  if(!owned||!target||target.value<=owned.value)throw fail(400,'Выбери предмет или целую сумму FC и более дорогую цель.');
  const q=upgradeQuote(uid);if(data.quote!==q.token)throw fail(409,'Шанс обновился. Обнови страницу перед попыткой.');
  if(coins&&!db.prepare('UPDATE users SET coins=coins-? WHERE id=? AND coins>=?').run(amount,uid,amount).changes)throw fail(400,'Недостаточно FunCoin.');
  if(!coins)db.prepare('DELETE FROM inventory WHERE id=? AND user_id=?').run(id,uid);
  const basis=upgradeBasis(owned,target,q.penalty),chance=basis/100,roll=crypto.randomInt(10000)/100,success=roll<chance;
  db.prepare('DELETE FROM upgrade_quotes WHERE user_id=?').run(uid);
  let bonusCount=0;
  if(success)addItem(uid,target);
  log(uid,'Апгрейд',owned.item_name+' → '+target.name+': '+(success?'успех':'неудача'));
  if(!success){
   const total=db.prepare('SELECT loss_remainder FROM users WHERE id=?').get(uid).loss_remainder+owned.value;
   bonusCount=Math.floor(total/LOSS_REWARD_THRESHOLD);
   db.prepare('UPDATE users SET loss_remainder=? WHERE id=?').run(total%LOSS_REWARD_THRESHOLD,uid);
   for(let i=0;i<bonusCount;i++)addItem(uid,itemById('beast_sphere'));
   if(bonusCount)log(uid,'Бонус за потери','Сфера Бестии ×'+bonusCount);
  }
  return {success,chance,roll,item:success?target:null,bonusCount};
 });return send(res,200,{...result,user:getUser(uid)});
}
if(url==='/api/sell'){
 const raw=Array.isArray(data.inventoryIds)?data.inventoryIds:[data.inventoryId];
 const ids=[...new Set(raw.map(Number))];if(!ids.length||ids.length>100||ids.some(x=>!Number.isSafeInteger(x)||x<1))throw fail(400,'Выбери от 1 до 100 предметов.');
 const total=tx(()=>{const items=inventory(uid).filter(x=>ids.includes(x.id));if(items.length!==ids.length)throw fail(400,'Предметы недоступны.');const sum=items.reduce((n,x)=>n+x.value,0);
 for(const id of ids)db.prepare('DELETE FROM inventory WHERE id=? AND user_id=?').run(id,uid);
 db.prepare('UPDATE users SET coins=coins+? WHERE id=?').run(sum,uid);log(uid,'Продажа',items.map(x=>x.item_name).join(', ')+' · +'+sum+' FC');return sum;});
 return send(res,200,{user:getUser(uid),sold:ids.length,total});
}
if(url==='/api/withdraw')throw fail(410,'Вывод FC и предметов недоступен. Все награды виртуальные.');
throw fail(404,'Не найдено.');
}catch(e){if(!e.status)console.error(e);if(!res.headersSent)send(res,e.status||500,{error:e.status?e.message:'Внутренняя ошибка.'});else res.end();}});
async function start(){
 if(adminEnabled){
  const existing=db.prepare('SELECT owner FROM users WHERE nick=?').get(adminNick);
  if(existing&&!existing.owner)throw Error('ADMIN_NICK already belongs to an unverified player. Choose a new owner nick.');
  if(!existing){
   const password=process.env.ADMIN_PASSWORD||'';
   if(password.length<16||password.length>128||password===adminKey)throw Error('First owner setup requires a distinct ADMIN_PASSWORD (16–128 characters)');
   const hash=await hashPassword(password);
   db.prepare('INSERT INTO users(nick,hash,anarchy,owner) VALUES(?,?,?,1)').run(process.env.ADMIN_NICK,hash,'Не указана');
  }
 }
 server.listen(Number(process.env.PORT??3000),()=>{console.log('FunGrade listening on '+server.address().port);if(process.env.TELEGRAM_STARS_ENABLED==='1'){stars.configure();setInterval(()=>{if(!stars.available())stars.configure()},60000).unref();}});
}
start().catch(e=>{console.error(e.message);process.exit(1)});




