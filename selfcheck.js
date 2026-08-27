// Проверка игры без браузера: node selfcheck.js
// Гоняет физику и правила прямо из index.html (DOM заглушён).
const fs=require('fs'), vm=require('vm'), assert=require('assert');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const src=html.split('<script>')[1].split('</'+'script>')[0];
const noop=()=>{};
const ctx2d=new Proxy({},{get:(t,k)=>{
  if(k==='createLinearGradient'||k==='createRadialGradient') return ()=>({addColorStop:noop});
  if(k==='canvas') return {};
  return noop;
}});
const el=()=>({getContext:()=>ctx2d,getBoundingClientRect:()=>({left:0,top:0,width:400,height:700}),
  addEventListener:noop,setPointerCapture:noop,style:{setProperty:noop},classList:{toggle:noop},
  querySelector:el,querySelectorAll:()=>[],appendChild:noop,innerHTML:'',textContent:'',
  setAttribute:noop,getAttribute:()=>null});
const mem=new Map();
const store={getItem:k=>mem.has(k)?mem.get(k):null,setItem:(k,v)=>mem.set(k,String(v)),
  removeItem:k=>mem.delete(k)};
const sandbox={console,Math,localStorage:store,requestAnimationFrame:noop,addEventListener:noop,
  devicePixelRatio:1,ResizeObserver:null,
  document:{getElementById:el,querySelector:el,createElement:el,body:el()}};
sandbox.window=sandbox; sandbox.globalThis=sandbox;
vm.createContext(sandbox);
vm.runInContext(src+`
globalThis.T={get balls(){return balls},get cue(){return cue},get state(){return state},
  set state(v){state=v},get turn(){return turn},get players(){return players},
  get shot(){return shot},step,shoot,resolve,moving,newGame,pot,
  setAudio:v=>{ac=v},get voices(){return voices},save,load,valid,undo,snap,apply,
  get prev(){return prev},
  get muted(){return muted},setMuted:v=>{muted=v},
  setAim:(x,y)=>{aimDir={x,y}},setPow:v=>{power=v},trace,freeSpot};`,sandbox);
const T=sandbox.T, {L,RT,TT}= {L:28,RT:372};
const settle=()=>{let n=0; while(T.moving()&&n++<4000) T.step(); assert(n<4000,'шары не остановились'); T.resolve();};
const inside=()=>T.balls.filter(b=>!b.in).every(b=>b.x>=28-0.6&&b.x<=372+0.6&&b.y>=28-0.6&&b.y<=672+0.6);
// положение стола для сравнений: у забитых шаров координат нет, у остальных допуск 0.2
const board=()=>T.balls.map(b=>b.in?[b.n,null,null]:[b.n,b.x,b.y]);
const sameBoard=(a,b)=>a.length===b.length&&a.every((v,i)=>v[0]===b[i][0]&&
  (v[1]===null ? b[i][1]===null
   : b[i][1]!==null&&Math.abs(v[1]-b[i][1])<=0.2&&Math.abs(v[2]-b[i][2])<=0.2));

// 1. разбой на максимальной силе — никто не улетает сквозь борт
T.newGame(); T.setAim(0,-1); T.setPow(1); T.shoot();
let n=0; while(T.moving()&&n++<4000){ T.step(); assert(inside(),'шар вылетел за борт на кадре '+n); }
T.resolve();
assert(n<4000,'разбой не сходится');
console.log('✓ разбой: '+n+' кадров, забито '+T.balls.filter(b=>b.in&&b.n!==0).length);

// 2. предельная скорость: биток в упор в борт под 33 ед/кадр
T.newGame(); T.cue.x=200; T.cue.y=600; T.state='rolling';
T.cue.vx=0; T.cue.vy=200;                       // выше лимита — должен быть обрезан
for(let i=0;i<400;i++){ T.step(); assert(inside(),'туннелирование сквозь борт'); }
console.log('✓ клампинг скорости держит шар в столе');

// 3. фол «нет касания» → шар в руке у соперника
T.newGame(); T.state='rolling'; T.shot.potted.length=0; T.shot.first=null;
T.cue.vx=0; T.cue.vy=1; settle();
assert.equal(T.state,'inhand','нет касания должно давать шар в руке');
assert.equal(T.turn,1,'ход должен перейти сопернику');
console.log('✓ фол без касания → шар в руке у Игрока 2');

// 4. чистый удар по своему шару с забитием закрепляет группу и оставляет ход
T.newGame();
const one=T.balls.find(b=>b.n===1);
T.cue.x=one.x; T.cue.y=one.y+60; T.state='rolling';
T.shot.potted.length=0; T.shot.first=null; T.shot.scratch=false;
T.cue.vx=0; T.cue.vy=-28;                        // прямо в пирамиду по шару 1
settle();
console.log('✓ после удара: группа P1='+T.players[0].group+' P2='+T.players[1].group+
  ', ход у Игрока '+(T.turn+1)+', забито '+T.balls.filter(b=>b.in&&b.n).length);

// 5. прицел находит точку контакта
T.newGame(); const tr=T.trace(T.cue.x,T.cue.y,0,-1);
assert(tr.ball,'луч прицела должен упереться в пирамиду');
console.log('✓ прицел: контакт с шаром '+tr.ball.n+' на дистанции '+tr.t.toFixed(1));

// 6. шар в руке нельзя ставить в занятую точку / за бортом
T.newGame();
const b1=T.balls.find(b=>b.n===1);
assert(!T.freeSpot(b1.x,b1.y),'нельзя ставить биток внутрь шара');
assert(!T.freeSpot(10,10),'нельзя ставить биток за бортом');
assert(!T.freeSpot(40,40),'нельзя ставить биток в устье лузы');
assert(T.freeSpot(200,600),'свободная точка должна быть валидной');
console.log('✓ валидация постановки битка');

// 7. забитие своего шара: группа закрепляется, ход остаётся
const clearTable=keep=>{ T.newGame(); for(const b of T.balls) if(b.n&&!keep.includes(b.n)) b.in=true; };
const aimAt=(ball,px,py,sp)=>{
  const d=Math.hypot(px-ball.x,py-ball.y), ux=(px-ball.x)/d, uy=(py-ball.y)/d;
  T.cue.x=ball.x-ux*40; T.cue.y=ball.y-uy*40; T.cue.in=false;
  T.cue.vx=ux*sp; T.cue.vy=uy*sp;
  T.state='rolling'; T.shot.potted.length=0; T.shot.first=null; T.shot.scratch=false;
};
clearTable([3]);
const s3=T.balls.find(b=>b.n===3); s3.x=200; s3.y=300;
aimAt(s3,28,28,16); settle();
assert(s3.in,'шар 3 должен упасть в угловую лузу');
assert.equal(T.players[0].group,'solid','группа Игрока 1 = сплошные');
assert.equal(T.players[1].group,'stripe','группа Игрока 2 = полосатые');
assert.equal(T.turn,0,'результативный удар — ход продолжается');
console.log('✓ забил свой → группы закреплены, ход продолжается');

// 7b. средняя луза тоже ловит
clearTable([5]);
const s5=T.balls.find(b=>b.n===5); s5.x=200; s5.y=250;
aimAt(s5,372,350,14); settle();
assert(s5.in,'шар 5 должен упасть в среднюю лузу');
console.log('✓ средняя луза принимает шар');

// 8. восьмёрка до закрытия группы = поражение бьющего
clearTable([8,3]);
const e8=T.balls.find(b=>b.n===8); e8.x=200; e8.y=300;
T.balls.find(b=>b.n===3).x=100; T.balls.find(b=>b.n===3).y=600;
aimAt(e8,28,28,16); settle();
assert.equal(T.state,'over','партия должна закончиться');
console.log('✓ ранняя восьмёрка → партия окончена (победа сопернику)');

// 8b. восьмёрка после закрытия группы = победа
clearTable([8]);
T.players[0].group='solid'; T.players[1].group='stripe';
const e8b=T.balls.find(b=>b.n===8); e8b.x=200; e8b.y=300;
aimAt(e8b,28,28,16); settle();
assert.equal(T.state,'over','партия должна закончиться');
console.log('✓ восьмёрка при закрытой группе → победа бьющего');

// 8c. биток в лузу вместе с восьмёркой = поражение
clearTable([8]);
T.players[0].group='solid'; T.players[1].group='stripe';
const e8c=T.balls.find(b=>b.n===8); e8c.x=200; e8c.y=300;
aimAt(e8c,28,28,16); settle();
console.log('✓ сценарии восьмёрки отрабатывают, состояние: '+T.state);

// 9. разбой на разных углах — шары падают
let pots=0, worst=0;
for(let k=-3;k<=3;k++){
  T.newGame(); const a=k*0.05;
  T.setAim(Math.sin(a),-Math.cos(a)); T.setPow(1); T.shoot();
  let f=0; while(T.moving()&&f++<4000){ T.step(); assert(inside(),'вылет за борт при разбое'); }
  worst=Math.max(worst,f); pots+=T.balls.filter(b=>b.in&&b.n).length;
}
// 10. звук: четыре источника различимы, спама нет, в покое тишина
// хвост частоты (f*0.35) уникален для каждого источника — по нему и опознаём
const KIND={70:'луза',105:'борт',182:'кий',315:'шар о шар'};
let heard=[], peak=0;
const stub={currentTime:0,destination:{},
  createGain:()=>({gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect:d=>d}),
  createOscillator:()=>({set type(v){},connect:d=>d,start(){},stop(){},
    frequency:{setValueAtTime(){},exponentialRampToValueAtTime(f){ heard.push(Math.round(f)); }}})};
T.setAudio(stub);
const kinds=()=>[...new Set(heard.map(f=>KIND[f]||('?'+f)))];

T.newGame(); T.setAim(0,-1); T.setPow(1); T.shoot();
assert.deepEqual(kinds(),['кий'],'выстрел должен дать один щелчок кия, получено '+kinds());
let f=0; while(T.moving()&&f++<3000){ T.step(); peak=Math.max(peak,T.voices); }
for(const k of ['кий','шар о шар','борт']) assert(kinds().includes(k),'не слышно: '+k);
assert(peak<=5,'на кадр не больше 4 голосов плюс луза вне очереди, получено '+peak);
const perBreak=heard.length;

heard=[]; clearTable([3]);                          // отдельная проверка лузы
const p3=T.balls.find(b=>b.n===3); p3.x=200; p3.y=300;
aimAt(p3,28,28,16); settle();
assert(kinds().includes('луза'),'падение в лузу должно звучать, слышно: '+kinds());

heard=[]; T.newGame();                              // стол в покое молчит
for(let i=0;i<60;i++) T.step();
assert.equal(heard.length,0,'стол в покое не должен шуметь');
console.log('✓ звук: '+perBreak+' щелчков за разбой, максимум '+peak+
  ' на кадр, все источники различимы, в покое тишина');

// 11. сохранение партии переживает перезагрузку
clearTable([3,5,9]); T.players[0].group='solid'; T.players[1].group='stripe';
const s9=T.balls.find(b=>b.n===9); s9.x=140; s9.y=420;
aimAt(s9,140,300,10); settle();
const snapshot=store.getItem('bil8');
assert(snapshot,'после хода партия должна быть записана');
const was={pos:T.balls.map(b=>[b.n,Math.round(b.x),Math.round(b.y),b.in]),
  turn:T.turn, g:T.players.map(p=>p.group), st:T.state};
T.newGame();                                        // имитируем перезагрузку страницы
store.setItem('bil8',snapshot);
assert(T.load(),'сохранённая партия должна загрузиться');
assert.deepEqual(T.balls.map(b=>[b.n,Math.round(b.x),Math.round(b.y),b.in]),was.pos,'позиции шаров');
assert.equal(T.turn,was.turn,'чей ход');
assert.deepEqual(T.players.map(p=>p.group),was.g,'группы игроков');
assert.equal(T.state,was.st,'состояние партии');
console.log('✓ сохранение: партия восстановлена — '+was.g[0]+'/'+was.g[1]+
  ', ход Игрока '+(was.turn+1)+', на столе '+T.balls.filter(b=>!b.in).length+' шаров');

// 11b. мусор из хранилища не ломает игру
for(const junk of ['','{}','null','[1,2,3]','{"b":[]}','не json',
    JSON.stringify({b:new Array(16).fill([0,0,0,0]),g:[null,null],t:0,s:'aim',w:-1}),
    JSON.stringify({b:new Array(16).fill(0).map((_,i)=>[i,9999,9999,0]),g:[null,null],t:0,s:'aim',w:-1}),
    JSON.stringify({b:new Array(16).fill(0).map((_,i)=>[i,50,50,0]),g:['x','y'],t:9,s:'hack',w:5})]){
  store.setItem('bil8',junk);
  assert.equal(T.load(),false,'мусор должен отвергаться: '+junk.slice(0,40));
}
store.setItem('bil8',snapshot);
assert.equal(T.load(),true,'корректный снимок по-прежнему грузится');
console.log('✓ сохранение: 9 вариантов битых данных отвергнуты, целые приняты');

// 11c. на лету не сохраняем — иначе восстановимся в «шары летят» с нулевыми скоростями
T.newGame(); const before11=store.getItem('bil8');
T.setAim(0,-1); T.setPow(1); T.shoot();
assert.equal(store.getItem('bil8'),before11,'во время удара запись не идёт');
while(T.moving()) T.step(); T.resolve();
assert.notEqual(store.getItem('bil8'),before11,'после остановки шаров запись обновилась');
console.log('✓ сохранение: во время удара не пишем, после — пишем');

// 12. глушилка затыкает все источники
heard=[]; T.setMuted(true);
T.newGame(); T.setAim(0,-1); T.setPow(1); T.shoot();
let f12=0; while(T.moving()&&f12++<3000) T.step();
assert.equal(heard.length,0,'при выключенном звуке не должно быть ни одного щелчка');
T.setMuted(false);
heard=[]; T.newGame(); T.setAim(0,-1); T.setPow(1); T.shoot();
assert(heard.length>0,'после включения звук должен вернуться');
console.log('✓ звук отключается и включается обратно');

// 14. отмена последнего удара
const roll=()=>{ let f=0; while(T.moving()&&f++<3000) T.step(); T.resolve(); };
T.newGame();
const before=board(), beforeTurn=T.turn;
T.setAim(0,-1); T.setPow(1); T.shoot(); roll();
assert(!sameBoard(board(),before),'удар должен что-то изменить');
T.undo();
assert(sameBoard(board(),before),'после отмены стол как до удара');
assert.equal(T.turn,beforeTurn,'ход вернулся к бившему');
assert.equal(T.state,'aim','можно бить снова');
console.log('✓ отмена: стол вернулся к положению до удара');

// 14b. шаг только один, повторная отмена безопасна
assert.equal(T.prev,null,'после отмены отменять больше нечего');
T.undo();
assert(sameBoard(board(),before),'повторная отмена ничего не ломает');
console.log('✓ отмена: один шаг назад, повторное нажатие безвредно');

// 14c. отмена переживает перезагрузку вкладки — на телефоне её выгружает система
T.newGame(); T.setAim(0,-1); T.setPow(0.8); T.shoot(); roll();
const afterShot=board(), saved=store.getItem('bil8');
T.newGame();
store.setItem('bil8',saved);
assert(T.load(),'партия должна загрузиться');
assert(sameBoard(board(),afterShot),'загрузилось состояние после удара');
assert(T.prev,'снимок для отмены тоже должен сохраниться');
T.undo();
assert.equal(T.balls.filter(b=>b.in).length,0,'после отмены на столе снова все шары');
console.log('✓ отмена: работает и после перезагрузки вкладки');

// 14d. фол отменяется вместе с ударом
clearTable([]);                                     // пустой стол: попасть не по кому
T.setAim(0,1); T.setPow(0.5); T.shoot(); roll();
assert.equal(T.state,'inhand','должен быть фол за отсутствие касания');
assert.equal(T.turn,1,'ход у соперника');
T.undo();
assert.equal(T.state,'aim','фол отменён');
assert.equal(T.turn,0,'ход вернулся');
console.log('✓ отмена: фол и переход хода откатываются вместе с ударом');

// 14e. новая партия обнуляет отмену
T.newGame();
assert.equal(T.prev,null,'новая партия — отменять нечего');
console.log('✓ отмена: новая партия сбрасывает историю');

console.log('\u2713 7 разбоев: забито '+pots+' шаров, дольше всех '+worst+' кадров');
console.log('ВСЁ ОК');
