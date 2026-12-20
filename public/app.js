const $=s=>document.querySelector(s);
const adminView=location.pathname==='/admin';
const adminRequested=new URLSearchParams(location.search).get('admin')==='1'||/^#admin(?:Panel|Users)$/.test(location.hash);
const chestSpriteLoads=new Map();
function preloadChestSprite(skin){if(!chestSpriteLoads.has(skin)){const image=new Image();const loaded=new Promise(resolve=>{image.onload=()=>resolve(true);image.onerror=()=>resolve(false)});image.src='/'+skin+'.webp';chestSpriteLoads.set(skin,{image,loaded})}return chestSpriteLoads.get(skin).loaded}
let me=null,inventory=[],catalog=[],cases=[],busy=false,upgrade=null,upgradeMode='item',serverOffset=0,adminInventory=null,welcomeOdds=[],treasure=null,collectData=null;
async function api(url,opts={}){const r=await fetch(url,{...opts,headers:{'Content-Type':'application/json','X-FunGrade':'1'}});const d=await r.json();if(!r.ok)throw Error(d.error||'Ошибка запроса');return d}
const post=(url,data={})=>api(url,{method:'POST',body:JSON.stringify(data)});
let timer;function toast(s){const t=$('#toast');t.textContent=s;t.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>t.classList.remove('show'),3500)}
async function action(fn){if(busy)return;busy=true;updateChance();updateWelcome();updateSelection();updateTreasureControls();try{await fn()}catch(e){toast(e.message)}finally{busy=false;updateChance();updateWelcome();updateSelection();updateTreasureControls()}}
function updateUser(u){if(me?.id!==u?.id){$('#caseDrop').classList.add('hidden');treasure=null;collectData=null;$('#collectInvoice').classList.add('hidden');clearAdminInventory();clearUserList();$('#adminInventoryForm').reset();$('#adminReason').value='';$('#promoAdminForm').reset();$('#promoCreateForm').reset();$('#promoRedeemForm').reset();$('#promoStatus').textContent='';$('#promoAdminResult').textContent='';}me=u;if(adminView&&!u?.admin){location.replace('/');return}if(!adminView&&adminRequested&&u?.admin){location.replace('/admin'+(/^#admin(?:Panel|Users)$/.test(location.hash)?location.hash:''));return}if(u?.server_now)serverOffset=u.server_now-Date.now();$('#gameContent').classList.toggle('hidden',!u);$('#gameNav').classList.toggle('hidden',!u||adminView);$('#balance').classList.toggle('hidden',!u);if(!u){$('#loginForm').classList.remove('hidden');$('#registerForm').classList.add('hidden');}$('#balance b').textContent=u?u.coins+' FC':'— FC';$('#accountState').textContent=u?'Вошёл: '+u.nick:'Не выполнен вход';$('#authPanel').classList.toggle('hidden',!!u);$('#profilePanel').classList.toggle('hidden',!u);$('#adminPanel').classList.toggle('hidden',!u?.admin||!adminView);$('#adminOpen').classList.toggle('hidden',!u?.admin||adminView);$('#adminBack').classList.toggle('hidden',!u?.admin||!adminView);if(!u?.admin)clearUserList();$('#promoHelperPanel').classList.toggle('hidden',!u?.promoHelper);$('#promoAdminState').textContent=u?.promoAssigned?'Доступ к промокодам включён.':'Доступ отключён. Назначь после регистрации.';$('#promoAdminButton').textContent=u?.promoAssigned?'Отключить доступ':'Назначить помощника';updateWelcome();$('#lossProgress').textContent='Учтено после последнего бонуса: '+(u?.loss_remainder??0)+' FC';if(u){if(!adminView)for(const skin of ['chest-silver','chest-teal','chest-gold'])preloadChestSprite(skin);$('#playerNick').textContent=u.nick;$('#anarchyForm [name=anarchy]').value=u.anarchy;}}
function activeDiscount(){return (me?.discountUntil??0)>Date.now()+serverOffset;}
function gamePrice(base){return activeDiscount()?Math.round(base*.8):base;}
function updateGamePrices(){
 const discounted=activeDiscount();
 for(const el of document.querySelectorAll('[data-base-price]')){
  const base=Number(el.dataset.basePrice);el.textContent='🪙 '+gamePrice(base)+' FC'+(discounted?' (−20%)':'');
 }
 const cost=$('#treasureCost');if(cost)cost.textContent=gamePrice(30)+' FC'+(discounted?' (−20%)':'');
 const status=$('#promoDiscountStatus');
 if(status)status.textContent=discounted?'Polarka активен до '+new Date(me.discountUntil).toLocaleString('ru-RU')+' · −20%':me?.discountUntil?'Скидка Polarka завершилась.':'';
 updateTreasureControls();
}
function updateWelcome(){
 const left=Math.max(0,(me?.welcome_next_at??0)-(Date.now()+serverOffset));const btn=$('#welcomeBtn'),state=$('#welcomeState');
 btn.disabled=busy||!me||left>0;btn.textContent=left?'Сундук на перезарядке':'Открыть бесплатно';
 const seconds=Math.ceil(left/1000),hours=Math.floor(seconds/3600),mins=Math.floor(seconds%3600/60),secs=seconds%60;
 state.textContent=left?'Следующий сундук через '+String(hours).padStart(2,'0')+':'+String(mins).padStart(2,'0')+':'+String(secs).padStart(2,'0'):'От 1 до 3 зачарованных золотых яблок · каждые 48 часов';
}
setInterval(()=>{updateWelcome();updateGamePrices()},1000);
function node(tag,text,cls){const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el}
function fillOdds(el,entries){
 el.replaceChildren();
 entries.forEach(x=>{const row=node('div',null,'odd');const item=node('div',null,'odd-item');item.append(node('span',x.icon,'odd-icon'),node('span',x.name),node('small',x.value+' FC · '+x.rarity));row.append(item,node('b',x.chance.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})+'%'));el.append(row)});
 el.append(node('small','Шансы округлены; выпадение определяется сервером.','odds-note'));
}
// Display-only reel; only the server response is the awarded item.
function makeReel(entries,winner,rand=Math.random){
 const pool=entries.length?entries:[winner],total=pool.reduce((n,x)=>n+(x.weight||1),0);
 const pick=()=>{let n=rand()*total;for(const x of pool){n-=x.weight||1;if(n<0)return x}return pool.at(-1)};
 const items=Array.from({length:31},pick),winnerIndex=25;items[winnerIndex]=winner;return {items,winnerIndex};
}
function showCaseDrop(item){const drop=$('#caseDrop');drop.replaceChildren(node('span',item.icon,'drop-icon'),node('div','Выпало: '+item.name+' · '+item.value+' FC','drop-name'));drop.classList.remove('hidden')}
function animateCase(name,entries,winner,tier=0){
 const dialog=$('#caseRoulette'),track=$('#rouletteTrack'),windowEl=$('#rouletteWindow'),button=$('#rouletteButton'),status=$('#rouletteStatus');
 const stage=$('#chestStage'),chest=$('#openingChest');
 $('#rouletteTitle').textContent=name;status.textContent='Сундук вращается…';status.classList.remove('revealed');
 stage.dataset.tier=String(tier);stage.classList.remove('is-open');stage.hidden=false;windowEl.hidden=true;chest.className='chest-render opening-render loading-render '+chestSkin(tier);setChestFrame(chest,0);
 track.replaceChildren();track.style.transform='none';
 const {items,winnerIndex}=makeReel(entries,winner);
 for(const item of items){
  const card=node('div',null,'reel-card');const rarity={'Обычный':'common','Редкий':'rare','Эпический':'epic','Легендарный':'legend'}[item.rarity]||'common';card.classList.add(rarity);
  card.append(node('span',item.icon,'reel-icon'),node('span',item.name,'reel-name'),node('b',item.value+' FC','reel-price'));track.append(card);
 }
 const winningCard=track.children[winnerIndex];
 if(typeof dialog.showModal!=='function'){showCaseDrop(winner);return Promise.resolve()}
 dialog.showModal();button.textContent='Пропустить анимацию';button.focus();
 const offset=()=>windowEl.clientWidth/2-(winningCard.offsetLeft+winningCard.offsetWidth/2);
 return new Promise(resolve=>{
  let active=[],done=false,frameRequest=0,finishFrames=null;
  const stop=()=>{for(const anim of active)anim.cancel();active=[];if(frameRequest)cancelAnimationFrame(frameRequest);if(finishFrames){const end=finishFrames;finishFrames=null;end()}};
  const realign=()=>{if(done&&!windowEl.hidden)track.style.transform='translateX('+offset()+'px)'};
  const cleanup=()=>{window.removeEventListener('resize',realign);dialog.removeEventListener('close',closed)};
  const showReel=()=>{stage.hidden=true;windowEl.hidden=false};
  const finish=()=>{
   if(done)return;done=true;stop();showReel();realign();winningCard.classList.add('reel-winner');status.classList.add('revealed');status.textContent='Выпало: '+winner.name+' · '+winner.value+' FC';button.textContent='Закрыть';button.onclick=()=>dialog.close();dialog.oncancel=null;showCaseDrop(winner);resolve();
  };
  const closed=()=>{finish();cleanup()};
  dialog.addEventListener('close',closed);window.addEventListener('resize',realign);
  button.onclick=finish;dialog.oncancel=e=>{e.preventDefault();finish()};
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||typeof track.animate!=='function'){finish();return}
  const play=(el,frames,options)=>{const anim=el.animate(frames,{fill:'forwards',...options});active.push(anim);return anim.finished};
  const spinFrames=(first,last,duration)=>new Promise(resolve=>{
   finishFrames=resolve;let start=null;
   const tick=now=>{
    if(done)return;
    if(start===null)start=now;
    const progress=Math.min(1,(now-start)/duration);
    setChestFrame(chest,first+Math.min(last-first,Math.floor(progress*(last-first+1))));
    if(progress<1){frameRequest=requestAnimationFrame(tick);return}
    frameRequest=0;finishFrames=null;resolve();
   };
   frameRequest=requestAnimationFrame(tick);
  });
  (async()=>{
   try{
    const loaded=await Promise.race([preloadChestSprite(chestSkin(tier)),new Promise(resolve=>setTimeout(()=>resolve(false),3000))]);
    if(done)return;
    if(loaded){
    chest.classList.remove('loading-render');
    await spinFrames(0,23,1100);
    if(done)return;
    setChestFrame(chest,0);status.textContent='Сундук открывается…';stage.classList.add('is-open');
    await spinFrames(24,32,650);
    }
    if(done)return;
    showReel();status.textContent='Рулетка предметов…';
    await play(track,[{transform:'translateX(0px)'},{transform:'translateX('+offset()+'px)'}],{duration:2350,easing:'cubic-bezier(.13,.72,.13,1)'});
    finish();
   }catch{finish()}
  })();
 });
}
function chestSkin(tier){return tier===1?'chest-teal':tier===2||tier==='free'?'chest-gold':'chest-silver'}
function setChestFrame(el,frame){el.style.backgroundPosition=(frame%6*20)+'% '+(Math.floor(frame/6)*20)+'%'}
function renderCases(){
 const grid=$('#caseGrid');grid.replaceChildren();
 cases.forEach((c,i)=>{
  const card=node('article',null,'case-card tier-'+i);
  const art=node('div',null,'case-icon');const crate=node('div',null,'chest-render card-render '+chestSkin(i));crate.setAttribute('aria-hidden','true');art.append(crate);
  const price=node('div','🪙 '+gamePrice(c.price)+' FC'+(activeDiscount()?' (−20%)':''),'price');price.dataset.basePrice=c.price;card.append(art,node('h3',c.name),node('p',c.desc),price);
  const details=node('details');details.append(node('summary','Предметы и шансы'));const odds=node('div',null,'odds');fillOdds(odds,c.odds);details.append(odds);card.append(details);
  const button=node('button','Открыть кейс','btn primary case-open');
  button.onclick=()=>action(async()=>{if(!me)throw Error('Сначала войди в аккаунт.');button.disabled=true;try{const d=await post('/api/case/open',{caseId:c.id});await animateCase(c.name,c.odds,d.item,i);await refresh()}finally{button.disabled=false}});
  card.append(button);grid.append(card);
 });
}
function renderInventory(){const list=$('#inventoryList');list.replaceChildren();if(!me||!inventory.length)list.textContent=me?'Инвентарь пуст. Открой первый кейс!':'Войди в аккаунт, чтобы увидеть инвентарь.';else inventory.forEach(x=>{const row=node('div',null,'inv-item');const check=node('input');check.type='checkbox';check.value=x.id;check.className='invcheck';check.setAttribute('aria-label','Выбрать '+x.item_name);check.onchange=updateSelection;const label=node('span');label.append(node('b',x.item_name),node('div',x.rarity+(x.paid?' · куплено за ⭐':''),'rarity'));const sell=node('button','Продать','btn ghost sell');sell.onclick=()=>action(async()=>{if(!confirm('Обменять '+x.item_name+' на '+x.value+' FunCoin?'))return;await post('/api/sell',{inventoryId:x.id});await refresh();toast('FunCoin начислены')});row.append(check,node('span',x.icon,'item-icon'),label,node('span',x.value+' FC','meta'),sell);list.append(row)});renderUpgrade();updateSelection()}
function selectedItems(){const ids=new Set([...document.querySelectorAll('.invcheck:checked')].map(x=>Number(x.value)));return inventory.filter(x=>ids.has(x.id))}
function updateSelection(){
 const items=selectedItems(),total=items.reduce((n,x)=>n+x.value,0);
 $('#selectedTotal').textContent='Выбрано: '+items.length+' · '+total+' FC';
 $('#sellSelected').disabled=busy||!items.length||items.length>100;
 $('#selectAll').disabled=busy||!inventory.length;
}
$('#selectAll').onclick=()=>{const checks=[...document.querySelectorAll('.invcheck')];const full=checks.length>0&&checks.slice(0,100).every(c=>c.checked);checks.forEach((c,i)=>c.checked=!full&&i<100);updateSelection()};
$('#sellSelected').onclick=()=>action(async()=>{const items=selectedItems(),total=items.reduce((n,x)=>n+x.value,0);if(!items.length||!confirm('Продать '+items.length+' предметов за '+total+' FC?'))return;const d=await post('/api/sell',{inventoryIds:items.map(x=>x.id)});await refresh();toast('Продано: '+d.sold+' · +'+d.total+' FC')});
function renderUpgrade(){
 const s=$('#sourceItem'),previous=s.value;s.replaceChildren();inventory.forEach(x=>s.append(new Option(x.item_name+' · '+x.value+' FC',x.id)));if(!inventory.length)s.append(new Option('Сначала получи предмет',''));if([...s.options].some(x=>x.value===previous))s.value=previous;
 $('#coinAvailable').textContent='Доступно: '+(me?.coins??0)+' FC';$('#coinAmount').max=Math.max(1,Math.min(me?.coins??0,Math.max(1,...catalog.map(x=>x.value-1))));renderTargets();
}
function currentSource(){
 if(upgradeMode==='item')return inventory.find(x=>x.id===Number($('#sourceItem').value));
 const n=Number($('#coinAmount').value);return Number.isSafeInteger(n)&&n>0&&n<=(me?.coins??0)?{value:n,icon:'🪙'}:null;
}
function renderTargets(){const t=$('#targetItem'),source=currentSource(),previous=t.value;t.replaceChildren();catalog.filter(x=>source&&x.value>source.value).forEach(x=>t.append(new Option(x.name+' · '+x.value+' FC',x.id)));if(!t.options.length)t.append(new Option('Нет доступной цели',''));if([...t.options].some(x=>x.value===previous))t.value=previous;updateChance()}
function setUpgradeMode(mode){upgradeMode=mode;$('.source-slot').setAttribute('data-source',mode);$('#sourceLabel').textContent=mode==='coins'?'Твои FunCoin':'Твой предмет';$('#sourceLabel').htmlFor=mode==='coins'?'coinAmount':'sourceItem';$('#sourceItem').classList.toggle('hidden',mode==='coins');$('#coinFields').classList.toggle('hidden',mode!=='coins');for(const btn of document.querySelectorAll('.mode')){btn.classList.toggle('active',btn.dataset.mode===mode);btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode))}resetWheel();renderTargets()}

let lastRoll=null;
const canvas=$('#upgradeWheel'),ctx=canvas.getContext('2d');
const angle=n=>n/100*Math.PI*2-Math.PI/2;
function drawWheel(chance,position=0,finished=false){
 if(!ctx)return;
 const c=300,r=220;
 ctx.clearRect(0,0,600,600);
 ctx.fillStyle='#101727';ctx.beginPath();ctx.arc(c,c,266,0,Math.PI*2);ctx.fill();
 ctx.lineWidth=8;ctx.strokeStyle='#45557d';ctx.stroke();
 const segment=(from,to,color)=>{if(to<=from)return;ctx.beginPath();ctx.arc(c,c,r,angle(from),angle(to));ctx.strokeStyle=color;ctx.lineWidth=54;ctx.stroke()};
 segment(0,100,chance===null?'#394653':'#c25050');if(chance!==null)segment(0,chance,'#66c782');
 for(let i=0;i<100;i+=5){const a=angle(i);ctx.beginPath();ctx.moveTo(c+Math.cos(a)*247,c+Math.sin(a)*247);ctx.lineTo(c+Math.cos(a)*(i%25===0?194:235),c+Math.sin(a)*(i%25===0?194:235));ctx.lineWidth=i%25===0?4:2;ctx.strokeStyle='#122026';ctx.stroke()}
 ctx.save();ctx.translate(c,c);ctx.rotate(angle(position)+Math.PI/2);
 ctx.fillStyle=finished?(position<chance?'#bdffd3':'#ffc2bd'):'#f7df91';ctx.strokeStyle='#5c421f';ctx.lineWidth=5;
 ctx.beginPath();ctx.moveTo(0,-257);ctx.lineTo(19,-218);ctx.lineTo(8,-218);ctx.lineTo(8,-181);ctx.lineTo(-8,-181);ctx.lineTo(-8,-218);ctx.lineTo(-19,-218);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
}
function selectedChance(){
 const source=currentSource(),target=catalog.find(x=>x.id===$('#targetItem').value);
 if(!source||!target||target.value<=source.value)return null;
 if(upgradeMode==='coins'){const base=Math.max(3,Math.min(75,Math.floor(source.value/target.value*75)));return upgrade?.coinChances?.[base]??null}
 return upgrade?.chances?.[source.item_id]?.[target.id]??null;
}
function updateChance(){
 const chance=selectedChance(),source=currentSource(),target=catalog.find(x=>x.id===$('#targetItem').value);
 $('#upgradeBtn').disabled=busy||chance===null;$('#sourceItem').disabled=busy;$('#targetItem').disabled=busy;$('#coinAmount').disabled=busy;document.querySelectorAll('.mode').forEach(b=>b.disabled=busy);
 $('#sourceArt').textContent=source?.icon??(upgradeMode==='coins'?'🪙':'⬡');$('#targetArt').textContent=target?.icon??'⬡';
 $('#sourceValue').textContent=source?source.value+' FC':'— FC';$('#targetValue').textContent=target?target.value+' FC':'— FC';
 $('#chance').textContent=chance===null?(upgradeMode==='coins'?'Введи доступную сумму и выбери цель':'Выбери предмет и цель'):'Следующая попытка: '+chance+'% · '+(upgradeMode==='coins'?'Сумма FC будет списана':'Предмет будет потрачен');
 if(!lastRoll){$('#wheelPercent').textContent=chance===null?'—':chance+'%';$('#wheelCaption').textContent='Шанс успеха';drawWheel(chance)}
}
function resetWheel(){lastRoll=null;$('#upgradeResult').textContent='';$('#upgradeResult').className='result';}
document.querySelectorAll('.mode').forEach(b=>b.onclick=()=>setUpgradeMode(b.dataset.mode));$('#coinAmount').oninput=()=>{resetWheel();renderTargets()};$('#sourceItem').onchange=()=>{resetWheel();renderTargets()};$('#targetItem').onchange=()=>{resetWheel();updateChance()};
function animateRoll(d){
 lastRoll=d;$('#wheelPercent').textContent=d.chance+'%';$('#wheelCaption').textContent='Апгрейд…';$('#upgradeResult').textContent='Результат определяется сервером…';
 const end=500+d.roll+0.005;
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){drawWheel(d.chance,d.roll+0.005,true);return Promise.resolve()}
 return new Promise(resolve=>{const start=performance.now();function frame(now){const t=Math.min(1,(now-start)/2400),eased=1-(1-t)**3;drawWheel(d.chance,end*eased%100,t===1);if(t<1)requestAnimationFrame(frame);else resolve()}requestAnimationFrame(frame)});
}
function renderHistory(d){const el=$('#history');el.replaceChildren();if(!me){el.textContent='Войди в аккаунт.';return}if(!d.history.length&&!d.requests.length){el.textContent='История пока пуста.';return}d.history.forEach(x=>el.append(node('div',x.action+' · '+x.detail,'history-row')));d.requests.forEach(x=>el.append(node('div','Демо-заявка #'+x.id+' · '+x.anarchy+' · '+JSON.parse(x.items).join(', '),'history-row')))}
$('#showRegister').onclick=()=>{$('#loginForm').classList.add('hidden');$('#registerForm').classList.remove('hidden');};
$('#showLogin').onclick=()=>{$('#registerForm').classList.add('hidden');$('#loginForm').classList.remove('hidden');};
function updateTreasureControls(){
 const active=!!treasure&&!treasure.finished,cost=gamePrice(30);
 $('#treasureStart').disabled=busy||!me||active||(me.coins<cost);
 $('#treasureStart').textContent=active?'Раунд уже начат':(treasure?.finished?'Новый раунд за ':'Начать за ')+cost+' FC';
 for(const btn of document.querySelectorAll('.treasure-cell'))btn.disabled=busy||!active||btn.dataset.opened==='1';
}
function renderTreasure(){
 const grid=$('#treasureGrid'),opened=new Map((treasure?.opened??[]).map(x=>[x.cell,x.kind])),remaining=new Set(treasure?.finished?treasure.remainingChests:[]);
 grid.replaceChildren();
 for(let i=0;i<64;i++){
  const kind=opened.get(i),missed=remaining.has(i),cell=node('button',kind==='chest'?'🧰':kind==='bomb'?'💣':missed?'🧰':'','treasure-cell');
  cell.type='button';cell.dataset.opened=kind?'1':'0';cell.setAttribute('aria-label','Ряд '+(Math.floor(i/8)+1)+', клетка '+(i%8+1)+(kind==='chest'?': сундук':kind==='bomb'?': бомба':missed?': ненайденный сундук':': закрыта'));
  if(kind)cell.classList.add(kind);else if(missed)cell.classList.add('missed');
  cell.onclick=()=>action(async()=>{try{const d=await post('/api/treasure/open',{roundId:treasure?.id,cell:i});treasure=d.round;updateUser(d.user);renderTreasure();if(d.round.finished)await refresh()}catch(e){await refresh();throw e}});
  grid.append(cell);
 }
 $('#treasureAttempts').textContent=treasure?.attempts??7;$('#treasureFound').textContent=(treasure?.found??0)+' / 5';$('#treasureEarned').textContent=(treasure?.earned??0)+' FC';
 const last=treasure?.opened?.at(-1);const closed=64-(treasure?.opened?.length??0),left=5-(treasure?.found??0);$('#treasureOdds').textContent=treasure?.finished?'Раунд завершён.':'Шанс следующего сундука: '+left+' из '+closed+' ('+(100*left/closed).toLocaleString('ru-RU',{maximumFractionDigits:2})+'%)';
 $('#treasureStatus').textContent=treasure?.finished?'Раунд завершён. Получено '+treasure.earned+' FC · итог '+(treasure.earned-30>=0?'+':'')+(treasure.earned-30)+' FC.':last?(last.kind==='chest'?'Найден сундук: +15 FC.':'Бомба: −1 попытка.')+' Закрытые сундуки переместились.':treasure?'Раунд начат. Выбери клетку.':'Начни раунд, чтобы открыть клетки.';
 updateTreasureControls();
}
$('#treasureStart').onclick=()=>action(async()=>{try{const d=await post('/api/treasure/start');treasure=d.round;updateUser(d.user);renderTreasure()}catch(e){await refresh();throw e}});
function renderCollectibles(){
 const grid=$('#collectGrid'),fcGrid=$('#fcGrid'),owned=$('#collectOwned');grid.replaceChildren();fcGrid.replaceChildren();owned.replaceChildren();
 if(!collectData){$('#collectStatus').textContent='Магазин недоступен.';return}
 $('#collectStatus').textContent=collectData.available?'Выбери пакет FC или коллекционный предмет.':'Оплата пока недоступна. История покупок доступна.';
 for(const x of collectData.offers){
  const card=node('article',null,'collect-card');card.append(node('div',x.icon,'collect-art'),node('strong',x.name),node('span',x.stars+' ⭐','collect-price'));
  const b=node('button','Выбрать','btn ghost');b.disabled=!collectData.available||x.stars>200;if(x.stars>200)b.textContent='Свыше лимита 200 ⭐';
  b.onclick=()=>action(async()=>{const accepted=confirm('Мне 18 лет или больше. '+x.name+' стоит '+x.stars+' ⭐. FC и предметы нельзя вывести, передать или обменять обратно на Stars.');if(!accepted)return;const d=await post('/api/collectibles/order',{itemId:x.id,accepted});$('#collectInvoiceText').textContent=x.name+' · '+x.stars+' ⭐. Покупка для аккаунта '+me.nick+'.';$('#collectInvoiceLink').href=d.url;$('#collectInvoice').classList.remove('hidden');$('#collectInvoice').scrollIntoView({block:'center'});await loadCollectibles()});
  card.append(b);(x.kind==='fc'?fcGrid:grid).append(card);
 }
 if(!collectData.items.length)owned.textContent='Покупок пока нет.';
 for(const x of collectData.items){const row=node('div',null,'collect-admin-row');row.append(node('strong',x.icon+' '+x.name),node('span',x.stars+' ⭐ · '+(x.kind==='fc'&&x.status==='paid'?'Начислено':collectStatuses[x.status]||x.status),'muted small'));owned.append(row)}
}
async function loadCollectibles(){collectData=me?await api('/api/collectibles'):null;renderCollectibles()}
$('#collectRefresh').onclick=()=>action(refresh);
async function refresh(){const d=await api('/api/me');updateUser(d.user);if(adminView)return;let data={items:[],history:[],requests:[]};if(me){const [inv,g]=await Promise.all([api('/api/inventory'),api('/api/treasure'),loadCollectibles(),loadPromoHelper()]);data=inv;treasure=g.round}else{treasure=null;collectData=null;renderCollectibles()}renderTreasure();updateGamePrices();inventory=data.items;upgrade=data.upgrade??null;renderInventory();renderHistory(data)}
async function loadPromoHelper(){
 if(!me?.promoHelper)return;
 const d=await api('/api/promos/helper');
 $('#promoHelperState').textContent=d.canCreate?'Можно создать код на '+d.month+'; он действует до конца месяца.':'Код на '+d.month+' уже создан.';
 $('#promoCreateForm').classList.toggle('hidden',!d.canCreate);$('#promoHelperStats').classList.toggle('hidden',!d.code);
 $('#promoCurrentCode').textContent=d.code||'—';$('#promoActivations').textContent=String(d.count);$('#promoEarned').textContent=d.earned+' FC';
}
$('#promoRedeemForm').onsubmit=e=>{e.preventDefault();action(async()=>{const form=e.target;const d=await post('/api/promos/redeem',{code:form.elements.code.value});form.reset();$('#promoStatus').textContent=d.discount?'Активирована скидка 20% на 48 часов!':'Зачислено +'+d.reward+' FC!';updateUser(d.user);updateGamePrices();await refresh();toast('Промокод активирован')})};
$('#promoCreateForm').onsubmit=e=>{e.preventDefault();action(async()=>{const form=e.target;await post('/api/promos/create',{code:form.elements.code.value});form.reset();await loadPromoHelper();toast('Код создан')})};
$('#promoAdminForm').onsubmit=e=>{e.preventDefault();action(async()=>{const form=e.target;try{const d=await post('/api/admin/promo-helper',{key:form.elements.key.value,enabled:!me?.promoAssigned});$('#promoAdminResult').textContent=d.enabled?'Помощник назначен.':'Доступ отключён.';await refresh()}finally{form.elements.key.value=''}})};
$('#welcomeBtn').onclick=()=>action(async()=>{if(!me)throw Error('Сначала создай аккаунт.');const d=await post('/api/welcome');await animateCase('Бесплатный сундук',welcomeOdds,d.item,'free');await refresh()});
let userListState=null,userListRequest=0;
function clearUserList(){
 userListRequest++;userListState=null;$('#userListForm').reset();$('#userListRows').replaceChildren();$('#userListBody').classList.add('hidden');$('#userListClose').classList.add('hidden');$('#userListStatus').textContent='';$('#userListPage').textContent='';
}
async function loadUserList(page=1){
 const form=$('#userListForm');
 if(!me?.admin||!form.elements.key.value){toast('Введи секретный ключ владельца.');return}
 const request=++userListRequest;
 try{
  const d=await post('/api/admin/users',{query:form.elements.query.value,key:form.elements.key.value,page});
  if(request!==userListRequest||!me?.admin)return;
  userListState=d;const rows=$('#userListRows');rows.replaceChildren();
  for(const u of d.users){
   const row=node('div',null,'user-list-row');
   const nick=node('button',u.nick,'user-nick');nick.type='button';nick.title='Выбрать игрока для управления';
   nick.onclick=()=>{clearAdminInventory();$('#adminInventoryForm [name=nick]').value=u.nick;$('#grantForm [name=nick]').value=u.nick;$('#adminInventoryForm').scrollIntoView({block:'center'});toast('Выбран игрок '+u.nick)};
   row.append(nick,node('b',u.coins+' FC','user-coins'),node('span',({owner:'Владелец',helper:'Помощник',player:'Игрок'})[u.role]||'Игрок','user-role'));rows.append(row)
  }
  if(!d.users.length)rows.append(node('p','Нет пользователей по этому запросу.','muted'));
  $('#userListStatus').textContent='Всего аккаунтов: '+d.total+' · Найдено: '+d.matched;
  $('#userListPage').textContent=d.page+' / '+d.pages;$('#userListPrev').disabled=d.page<=1;$('#userListNext').disabled=d.page>=d.pages;
  $('#userListBody').classList.remove('hidden');$('#userListClose').classList.remove('hidden');
 }catch(e){if(request===userListRequest)clearUserList();throw e}
}
$('#userListForm').onsubmit=e=>{e.preventDefault();action(()=>loadUserList(1))};
$('#userListPrev').onclick=()=>action(()=>loadUserList(Math.max(1,(userListState?.page??1)-1)));
$('#userListNext').onclick=()=>action(()=>loadUserList((userListState?.page??1)+1));
$('#userListClose').onclick=clearUserList;
$('#userListForm [name=query]').oninput=()=>{userListRequest++;userListState=null;$('#userListBody').classList.add('hidden');$('#userListRows').replaceChildren();$('#userListStatus').textContent='Нажми «Показать список» для поиска.'};
$('#grantForm').onsubmit=e=>{e.preventDefault();action(async()=>{const data=Object.fromEntries(new FormData(e.target));try{const result=await post('/api/admin/grant',data);$('#grantResult').textContent='Начислено '+data.amount+' FC игроку '+data.nick+'. Баланс: '+result.coins+' FC.';await refresh();toast('Начисление успешно');}finally{e.target.elements.key.value=''}})};
const collectStatuses={pending:'Ожидает оплаты',approved:'Оплата обрабатывается',paid:'Оплачено',refunding:'Возврат обрабатывается',refunded:'Возвращено'};
function renderAdminCollectibles(d){
 const list=$('#adminCollectibles');list.replaceChildren();
 if(!d.collectibles?.length){list.textContent='Нет оплаченных покупок.';return}
 for(const x of d.collectibles){
  const row=node('div',null,'collect-admin-row'),name=node('div',x.icon+' '+x.name+' · '+x.stars+' ⭐');
  row.append(name,node('small',collectStatuses[x.status]||x.status,'muted'));
  if(['paid','refunding'].includes(x.status)){
   const button=node('button',x.status==='refunding'?'Повторить проверку возврата':'Отозвать с возвратом ⭐','btn danger');
   button.onclick=()=>action(async()=>{
    const form=$('#adminInventoryForm'),key=form.elements.key.value,reason=$('#adminReason').value.trim();
    if(!key||!reason){toast('Введи секретный ключ и причину возврата.');return}
    if(!confirm('Вернуть '+x.stars+' ⭐ покупателю и отозвать '+x.name+' у '+d.nick+'?'))return;
    try{const result=await post('/api/admin/refund-collectible',{nick:d.nick,orderId:x.id,key,reason});renderAdminInventory(result);$('#adminReason').value='';$('#adminInventoryStatus').textContent='Возврат подтверждён Telegram.';await refresh()}catch(e){clearAdminInventory();throw e}finally{form.elements.key.value=''}
   });row.append(button);
  }list.append(row);
 }
}
function clearAdminInventory(){adminInventory=null;$('#adminInventoryResult').classList.add('hidden');$('#adminItems').replaceChildren();$('#adminCollectibles').replaceChildren();$('#adminInventoryStatus').textContent='';$('#adminRemove').disabled=true}
function selectedAdminIds(){return [...document.querySelectorAll('.admin-item-check:checked')].map(x=>Number(x.value))}
function updateAdminRemove(){const n=selectedAdminIds().length;$('#adminRemove').disabled=!n||n>100;$('#adminRemove').textContent=n?'Удалить выбранные ('+n+')':'Удалить выбранные'}
function renderAdminInventory(d){
 adminInventory=d;$('#adminInventoryResult').classList.remove('hidden');$('#adminTarget').textContent=d.nick+' · '+d.items.length+' шт.';const list=$('#adminItems');list.replaceChildren();
 if(!d.items.length)list.textContent='Инвентарь пуст.';
 for(const x of d.items){const row=node('label',null,'admin-item');const check=node('input');check.type='checkbox';check.value=x.id;check.className='admin-item-check';check.onchange=updateAdminRemove;check.disabled=!!x.paid;row.append(check,node('span',x.icon,'item-icon'),node('span',x.item_name+(x.paid?' · оплачено ⭐':'')),node('b',x.value+' FC'));list.append(row)}
 renderAdminCollectibles(d);updateAdminRemove();
}
$('#adminInventoryForm [name=nick]').oninput=clearAdminInventory;
$('#adminInventoryForm').onsubmit=e=>{e.preventDefault();action(async()=>{const form=e.target,fields=Object.fromEntries(new FormData(form));clearAdminInventory();try{const d=await post('/api/admin/inventory',fields);renderAdminInventory(d)}finally{form.elements.key.value=''}})};
$('#adminRemove').onclick=()=>action(async()=>{
 if(!adminInventory)return;const ids=selectedAdminIds(),form=$('#adminInventoryForm'),key=form.elements.key.value;
 if(!ids.length||ids.length>100)return;if(!key){toast('Введи секретный ключ владельца ещё раз.');form.elements.key.focus();return}
 if(!confirm('Безвозвратно удалить '+ids.length+' предметов у '+adminInventory.nick+'?'))return;
 try{const d=await post('/api/admin/remove-items',{nick:adminInventory.nick,key,inventoryIds:ids,reason:$('#adminReason').value});renderAdminInventory(d);$('#adminReason').value='';$('#adminInventoryStatus').textContent='Удалено предметов: '+d.removed;await refresh();toast('Предметы удалены')}finally{form.elements.key.value=''}
});
$('#registerForm').onsubmit=e=>{e.preventDefault();action(async()=>{await post('/api/register',Object.fromEntries(new FormData(e.target)));e.target.reset();await refresh();toast('Аккаунт создан! Тебя ждёт бесплатный сундук.')})};
$('#loginForm').onsubmit=e=>{e.preventDefault();action(async()=>{await post('/api/login',Object.fromEntries(new FormData(e.target)));e.target.reset();await refresh();toast('С возвращением!')})};
$('#logout').onclick=()=>action(async()=>{await post('/api/logout');await refresh();resetWheel();toast('Вы вышли')});
$('#anarchyForm').onsubmit=e=>{e.preventDefault();action(async()=>{await post('/api/profile',Object.fromEntries(new FormData(e.target)));await refresh();toast('Анархия сохранена')})};
$('#upgradeBtn').onclick=()=>action(async()=>{
 resetWheel();updateChance();const d=await post('/api/upgrade',{mode:upgradeMode,amount:Number($('#coinAmount').value),inventoryId:$('#sourceItem').value,targetId:$('#targetItem').value,quote:upgrade?.token});
 await animateRoll(d);
 $('#wheelCaption').textContent=d.success?'УСПЕХ':'НЕУДАЧА';
 $('#upgradeResult').className='result '+(d.success?'win':'loss');
 $('#upgradeResult').textContent=d.success?'Успех! '+d.item.name+' · шанс '+d.chance+'%':(upgradeMode==='coins'?'Неудача. FunCoin потрачены · шанс ':'Неудача. Предмет потерян · шанс ')+d.chance+'%';
 if(d.bonusCount)$('#upgradeResult').textContent+=' · Бонус: Сфера Бестии ×'+d.bonusCount;
 await refresh();
});
(async()=>{await refresh();if(adminView)return;const d=await api('/api/catalog');catalog=d.catalog;cases=d.cases;welcomeOdds=d.welcomeOdds;renderCases();fillOdds($('#welcomeOdds .odds'),welcomeOdds);renderUpgrade();})().catch(e=>toast(e.message));



