'use strict';
const HELPER_NICK='vh4ka1';
const REWARD=10;
const DISCOUNT_CODE='POLARKA',DISCOUNT_MS=48*60*60*1000;
const monthFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit'});
function calendarMonth(now){
 const fields=Object.fromEntries(monthFormat.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 return fields.year+'-'+fields.month;
}
module.exports=function createPromos({db,tx,log,fail,now=Date.now}){
 db.exec(`CREATE TABLE IF NOT EXISTS promo_codes(
 id INTEGER PRIMARY KEY,code TEXT NOT NULL UNIQUE COLLATE NOCASE,month TEXT NOT NULL UNIQUE,
 helper_id INTEGER NOT NULL REFERENCES users(id),created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS promo_discounts(user_id INTEGER PRIMARY KEY REFERENCES users(id),activated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS promo_redemptions(
 promo_id INTEGER NOT NULL REFERENCES promo_codes(id),user_id INTEGER NOT NULL REFERENCES users(id),
 redeemed_at INTEGER NOT NULL,PRIMARY KEY(promo_id,user_id));`);
 // Bind the named helper to the already-existing account once, not to any future registrant.
 const existing=db.prepare('SELECT id FROM users WHERE nick=? COLLATE NOCASE').get(HELPER_NICK);
 db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)').run('promo_helper_id',String(existing?.id||0));
 const helperId=()=>Number(db.prepare("SELECT value FROM settings WHERE key='promo_helper_id'").get().value);
 const isHelper=uid=>!!uid&&helperId()===uid;
 const needHelper=uid=>{if(!isHelper(uid))throw fail(403,'Создавать промокоды может только назначенный помощник.');};
 const codeValue=raw=>{
  if(typeof raw!=='string'||!/^[a-zA-Z0-9_-]{4,24}$/.test(raw.trim()))throw fail(400,'Код: от 4 до 24 латинских букв, цифр, - или _.');
  return raw.trim().toUpperCase();
 };
 function discountUntil(uid){const row=db.prepare('SELECT activated_at FROM promo_discounts WHERE user_id=?').get(uid);return row?row.activated_at+DISCOUNT_MS:0;}
 function price(uid,base){return discountUntil(uid)>now()?Math.round(base*.8):base;}
 function info(uid){
  needHelper(uid);
  const month=calendarMonth(now()),row=db.prepare('SELECT id,code,month,helper_id FROM promo_codes WHERE month=?').get(month);
  const own=row?.helper_id===uid?row:null;
  const count=own?db.prepare('SELECT COUNT(*) n FROM promo_redemptions WHERE promo_id=?').get(own.id).n:0;
  const total=db.prepare('SELECT COUNT(*) n FROM promo_redemptions r JOIN promo_codes p ON p.id=r.promo_id WHERE p.helper_id=?').get(uid).n;
  return {month,code:own?.code||null,canCreate:!row,count,earned:count*REWARD,totalEarned:total*REWARD};
 }
 function create(uid,raw){
  const code=codeValue(raw);
  tx(()=>{
   needHelper(uid);
   if(code===DISCOUNT_CODE)throw fail(409,'Этот код зарезервирован для акции.');
   const created=now(),month=calendarMonth(created);
   if(db.prepare('SELECT id FROM promo_codes WHERE month=?').get(month))throw fail(409,'В этом месяце код уже создан. Новый можно создать в следующем календарном месяце.');
   if(db.prepare('SELECT id FROM promo_codes WHERE code=?').get(code))throw fail(409,'Такой код уже использовался. Придумай новый.');
   db.prepare('INSERT INTO promo_codes(code,month,helper_id,created_at) VALUES(?,?,?,?)').run(code,month,uid,created);
   log(uid,'Промокод создан',code+' · '+month);
  });
  return info(uid);
 }
 function redeem(uid,raw){
  const code=codeValue(raw);
  return tx(()=>{
   const time=now();
   if(code===DISCOUNT_CODE){
    if(db.prepare('SELECT 1 FROM promo_discounts WHERE user_id=?').get(uid))throw fail(409,'Polarka уже активирован на этом аккаунте.');
    db.prepare('INSERT INTO promo_discounts VALUES(?,?)').run(uid,time);
    log(uid,'Промокод','POLARKA · скидка 20% на кейсы и поиск сундуков на 48 часов');
    return {discount:20,discountUntil:time+DISCOUNT_MS};
   }
   const row=db.prepare('SELECT * FROM promo_codes WHERE code=?').get(code);
   if(!row||row.month!==calendarMonth(time)||!isHelper(row.helper_id))throw fail(404,'Код недействителен или срок истёк.');
   if(uid===row.helper_id)throw fail(403,'Нельзя активировать собственный код.');
   if(db.prepare('SELECT 1 FROM promo_redemptions WHERE promo_id=? AND user_id=?').get(row.id,uid))throw fail(409,'Ты уже активировал этот промокод.');
   db.prepare('INSERT INTO promo_redemptions VALUES(?,?,?)').run(row.id,uid,time);
   const credit=db.prepare('UPDATE users SET coins=coins+? WHERE id=?');
   if(credit.run(REWARD,uid).changes!==1||credit.run(REWARD,row.helper_id).changes!==1)throw fail(409,'Аккаунт недоступен.');
   log(uid,'Промокод','+'+REWARD+' FC · '+code);log(row.helper_id,'Бонус помощника','+'+REWARD+' FC · '+code);
   return {reward:REWARD};
  });
 }
 function assign(owner,enabled){
  if(typeof enabled!=='boolean')throw fail(400,'Укажи действие.');
  return tx(()=>{
   const target=db.prepare('SELECT id,nick FROM users WHERE nick=? COLLATE NOCASE').get(HELPER_NICK);
   if(enabled&&!target)throw fail(404,'Помощник vh4ka1 ещё не зарегистрирован.');
   db.prepare("UPDATE settings SET value=? WHERE key='promo_helper_id'").run(String(enabled?target.id:0));
   log(owner,enabled?'Доступ помощника выдан':'Доступ помощника отключён',HELPER_NICK);
   return {enabled:!!helperId()};
  });
 }
 return {isHelper,hasHelper:()=>helperId()>0,info,create,redeem,assign,discountUntil,price};
};
