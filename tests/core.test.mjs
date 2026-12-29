import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {Core as C,fixture as s,plain,fakeStorage,service,root,loadTS} from './helpers.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('初始配置 CNY 100，默认六币种',()=>assert.deepEqual(plain(C.normalizeConfig(null)),{codes:['USD','CNY','CAD','EUR','GBP','AUD'],base:'CNY',amount:100}));
test('点击基准保留等值，往返不丢精度',()=>{let c=C.normalizeConfig(null);const usd=C.changeBase(c,'USD',s);near(usd.amount,100/7);near(C.changeBase(usd,'CNY',s).amount,100);assert.equal(usd.base,'USD');assert.deepEqual(plain(usd.codes),plain(c.codes));});
test('切换基准行币种也维持等值，非基准行不影响输入',()=>{const c=C.normalizeConfig(null),r=C.replaceCurrency(c,1,'JPY',s);assert.equal(r.base,'JPY');near(r.amount,100/8.4*160);const r2=C.replaceCurrency(c,0,'CHF',s);assert.equal(r2.base,'CNY');assert.equal(r2.amount,100);assert.equal(c.codes[0],'USD');});
test('拒绝重复、无行情币种和非法行',()=>{const c=C.normalizeConfig(null);assert.throws(()=>C.replaceCurrency(c,0,'CNY',s),/其他行/);assert.throws(()=>C.replaceCurrency(c,0,'BTC',s));assert.throws(()=>C.replaceCurrency(c,6,'JPY',s));assert.throws(()=>C.convert(100,'CNY','RUB',s));});
test('中文、代码及地区搜索，限制可用币种',()=>{assert.equal(C.search('人民币',Object.keys(s.rates))[0].code,'CNY');assert.equal(C.search(' usd ',Object.keys(s.rates))[0].code,'USD');assert.equal(C.search('日本',Object.keys(s.rates))[0].code,'JPY');assert.equal(C.search('日本',['USD']).length,0);assert.equal(C.search('德国',['EUR'])[0].code,'EUR');});
test('四则优先级、小数、一元负数和连续计算',()=>{for(const [e,n] of [['2+3×4',14],['18÷3×2',12],['100-25-5',70],['.5+.25',.75],['-3×-2+1',7],['0.1+0.2',.3],['8÷2+7×2-3',15]])near(C.calculate(e),n);});
test('除零、未完成、重复小数、注入及溢出均失败',()=>{for(const e of ['1÷0','1+','1..2','1e5','Math.random()','1;alert(1)','2**3','9999999999999999',''])assert.throws(()=>C.calculate(e));});
test('键盘小数、退格、清空与运算替换',()=>{assert.equal(C.keyInput('0','.'),'0.');assert.equal(C.keyInput('1.2','.'),'1.2');assert.equal(C.keyInput('1+','.'),'1+0.');assert.equal(C.keyInput('1+','×'),'1×');assert.equal(C.keyInput('12','⌫'),'1');assert.equal(C.keyInput('1','⌫'),'0');assert.equal(C.keyInput('123','AC'),'0');});
test('最新数据校验，包括日期、正数、缺失和不同日期',()=>{const raw=Object.entries(s.rates).map(([quote,rate])=>({date:s.date,base:'EUR',quote,rate}));assert.deepEqual(plain(C.parseLatest(raw)),s);assert.throws(()=>C.parseLatest(raw.map((r,i)=>i? r:{...r,rate:0})));assert.throws(()=>C.parseLatest(raw.slice(1)));assert.throws(()=>C.parseLatest(raw.map((r,i)=>i?r:{...r,date:'2026-01-03'})));assert.equal(C.validDate('2026-02-30'),false);assert.equal(C.validDate('2026-99-99'),false);});
test('配置损坏或重复时恢复默认，不生成行情',()=>{assert.equal(C.normalizeConfig({...C.normalizeConfig(null),codes:['USD','USD']}).amount,100);assert.throws(()=>C.validateSnapshot(null));assert.throws(()=>C.validateSnapshot({date:'2026-01-02',rates:{USD:1}}));});
test('真实历史排序、统计、重复拒绝及周期范围',()=>{const rows=[{date:'2026-01-05',base:'USD',quote:'CNY',rate:7.5},{date:'2026-01-02',base:'USD',quote:'CNY',rate:7}];const parsed=C.parseHistory(rows,'USD','CNY','2026-01-01','2026-01-07');assert.equal(parsed[0].date,'2026-01-02');const t=C.statistics(parsed);near(t.high,7.5);near(t.low,7);near(t.average,7.25);near(t.change,100/14);assert.throws(()=>C.parseHistory([...rows,rows[0]],'USD','CNY','2026-01-01','2026-01-07'));assert.throws(()=>C.parseHistory([], 'USD','CNY','2026-01-01','2026-01-07'));assert.equal(C.historyRange('2026-01-30',30).from,'2026-01-01');assert.throws(()=>C.historyRange('2026-01-07',1));assert.throws(()=>C.historyRange('2026-01-07',7));});
test('网络成功保存缓存，失败只使用真实缓存并标明离线',async()=>{const store=fakeStorage();let r=await C.cached(store,'latest',async()=>s,C.validateSnapshot);assert.equal(r.offline,false);r=await C.cached(store,'latest',async()=>{throw new Error('网络断开')},C.validateSnapshot);assert.equal(r.offline,true);assert.match(r.warning,/网络断开/);assert.deepEqual(plain(r.value),s);});
test('无缓存、损坏缓存、错误JSON不会合成兜底数据',async()=>{const store=fakeStorage({latest:{date:'错误'}});await assert.rejects(C.cached(store,'latest',async()=>{throw new Error('HTTP 503')},C.validateSnapshot),/没有可用缓存/);await assert.rejects(C.cached(fakeStorage(),'latest',async()=>({rates:{}}),C.validateSnapshot));});
test('存储失败明确提示，但保留成功网络结果',async()=>{const r=await C.cached({get:()=>null,set:()=>false},'latest',async()=>s,C.validateSnapshot);assert.equal(r.offline,false);assert.match(r.warning,/缓存保存失败/);});
test('实际service的HTTP错误、离线缓存与配置保存路径',async()=>{const storage=fakeStorage({'rates.ecb.v2':s});const svc=service(storage,async()=>({ok:false,status:503}));const r=await svc.latest();assert.equal(r.offline,true);assert.match(r.warning,/503/);assert.deepEqual(plain(svc.saveConfig(C.normalizeConfig(null))),plain(C.normalizeConfig(null)));assert.equal(storage.get('config.v1').amount,100);await assert.rejects(service(fakeStorage(),async()=>({ok:false,status:404})).latest(),/没有可用缓存/);});
test('service历史缓存成功和错误路径',async()=>{const storage=fakeStorage(),rows=[{date:'2026-01-02',base:'USD',quote:'CNY',rate:7}];const args={base:'USD',quote:'CNY',days:30,end:'2026-01-02'};const svc=service(storage,async()=>({ok:true,json:async()=>rows}));assert.equal((await svc.history(args)).offline,false);const bad=service(storage,async()=>{throw new Error('离线')});assert.equal((await bad.history(args)).offline,true);await assert.rejects(bad.history({...args,quote:'USD'}),/不同币种/);});
test('浏览器业务构建与源代码结果一致',()=>{const context={};vm.runInNewContext(readFileSync(root+'web/core.js','utf8')+';this.result=Core.calculate("2+3×4");',context);assert.equal(context.result,C.calculate('2+3×4'));});
test('休市日起点携带的区间外实值不冒充周期内记录',()=>{const records=[{date:'2026-09-11',base:'AUD',quote:'USD',rate:.71728},{date:'2026-09-14',base:'AUD',quote:'USD',rate:.716}];const parsed=C.parseHistory(records,'AUD','USD','2026-09-13','2026-10-12');assert.equal(parsed.length,1);assert.equal(parsed[0].date,'2026-09-14');assert.throws(()=>C.parseHistory([records[0]],'AUD','USD','2026-09-13','2026-10-12'),/没有历史/);});

test('原生桥回传的配置字段顺序不同也能保存',()=>{const storage=fakeStorage();const svc=service(storage,async()=>({ok:true}));const saved=svc.saveConfig({amount:14.285714285714286,base:'USD',codes:['USD','CNY','CAD','EUR','GBP','AUD']});assert.equal(saved.base,'USD');assert.equal(storage.get('config.v1').amount,14.285714285714286);assert.throws(()=>svc.saveConfig({amount:1,base:'USD',codes:['USD']}),/配置格式不正确/);});

test('日内行情解析、美元中间腿交叉及24小时截取',()=>{const H=3600000,mk=(n,f)=>({chart:{result:[{timestamp:Array.from({length:n},(_,i)=>1700000000+i*1800),indicators:{quote:[{close:Array.from({length:n},(_,i)=>i===2?null:f(i))}]}}]}});const a=C.parseYahoo(mk(100,i=>7+i/100)),b=C.parseYahoo(mk(100,i=>.8));assert.equal(a.length,99);assert.throws(()=>C.parseYahoo({}),/格式异常/);assert.throws(()=>C.parseYahoo(mk(2,()=>0)),/不足/);const cny=C.crossIntraday('CNY','USD',a,null,24);const start=a.at(-1).t-24*H;assert.equal(Date.parse(cny[0].date),start);assert.equal(cny[0].rate,1/a.find(p=>p.t===start).v);assert.equal(Date.parse(cny.at(-1).date),a.at(-1).t);assert.equal(cny.length,49);const eurGbp=C.crossIntraday('EUR','GBP',b,a,24);assert.ok(Math.abs(eurGbp.at(-1).rate-a.at(-1).v/.8)<1e-9);assert.equal(C.validateIntraday(cny,'CNY','USD',24).length,cny.length);assert.throws(()=>C.validateIntraday(cny,'USD','CNY',24),/损坏/);});
test('service日内行情走真实请求路径、缓存失败回退',async()=>{const body={chart:{result:[{timestamp:[1700000000,1700001800,1700003600],indicators:{quote:[{close:[7.1,7.2,7.0]}]}}]}};const urls=[];const storage=fakeStorage();let fail=false;const svc=service(storage,async u=>{urls.push(u);if(fail)return {ok:false,status:429};return {ok:true,json:async()=>body}});const r=await svc.intraday({base:'CNY',quote:'USD',hours:24});assert.ok(urls.every(u=>u.includes('USDCNY=X')&&u.includes('interval=15m')));assert.equal(r.value.length,3);assert.equal(r.offline,false);fail=true;const off=await svc.intraday({base:'CNY',quote:'USD',hours:24});assert.equal(off.offline,true);await assert.rejects(svc.intraday({base:'CNY',quote:'USD',hours:12}),/无效/);});

test('搜索Set查找与原数组查找逐项等价，保留目录顺序且不修改可用列表',()=>{
 const codes=plain(C.CURRENCIES.map(c=>c.code));
 const queries=['',' ',' UsD ','日本','德国','加密','盎司','不存在',...codes,...C.CURRENCIES.map(c=>c.name)];
 const lists=[[],codes,[...codes].reverse(),codes.filter((_,i)=>i%2===0),['USD','USD','CNY','UNKNOWN']];
 for(const available of lists){const before=[...available];for(const query of queries){const q=query.trim().toLowerCase();const expected=C.CURRENCIES.filter(c=>available.includes(c.code)&&`${c.code} ${c.name} ${c.region}`.toLowerCase().includes(q));assert.deepEqual(plain(C.search(query,available)),plain(expected));}assert.deepEqual(available,before);}
});

test('history.keys存储损坏为非数组时自动自愈，不中断历史与日内读取',async()=>{
 const storage=fakeStorage({'history.keys':{corrupted:true}});
 const rows=[{date:'2026-01-02',base:'USD',quote:'CNY',rate:7}];
 const svc=service(storage,async()=>({ok:true,json:async()=>rows}));
 const r=await svc.history({base:'USD',quote:'CNY',days:30,end:'2026-01-02'});
 assert.equal(r.offline,false);
 assert.deepEqual(plain(storage.get('history.keys')),['history.ecb.USD.CNY.30.2026-01-02']);
 assert.throws(()=>C.parseSource('unknown-source',{}),/未知汇率源/);
});

test('同源并发共享请求，完成或失败后释放，不影响其他来源',async()=>{
 const storage=fakeStorage();let count=0,fail=false;
 const svc=service(storage,async()=>{count++;if(fail)throw Error('offline');return {ok:true,json:async()=>({date:s.date,eur:s.rates})}});
 const read=()=>svc.latest('fawaz-pages',true);
 const [a,b]=await Promise.all([read(),read(),svc.latest('fawaz-cdn')]);
 assert.equal(count,2);assert.deepEqual(plain(a),plain(b));
 fail=true;assert.ok((await read()).offline);fail=false;assert.equal((await read()).offline,false);assert.equal(count,4);
 const empty=service(fakeStorage(),async()=>{throw Error('no data')});
 await assert.rejects(empty.latest('er'),/没有可用缓存/);await assert.rejects(empty.latest('er'),/限频/);
});
test('独立运行环境共享缓存时，迟到的旧报价不能覆盖更新的行情和取得时间',async()=>{
 const store=fakeStorage(),key='fawaz-pages',cache=C.SOURCE_MAP.get(key).cache;
 let release;const pending=new Promise(r=>release=r);
 const slow=service(store,async()=>({ok:true,json:()=>pending}));
 const fast=service(store,async()=>({ok:true,json:async()=>({date:'2026-12-12',eur:s.rates})}));
 const late=slow.latest(key);await fast.latest(key,true);
 const stamp=store.get(cache+'.fetchedAt');release({date:'2026-12-11',eur:{...s.rates,USD:1.9}});
 const result=await late;
 assert.equal(result.value.date,'2026-12-12');assert.equal(store.get(cache).date,'2026-12-12');assert.equal(store.get(cache+'.fetchedAt'),stamp);
 assert.equal((await slow.latest(key)).value.rates.USD,s.rates.USD);
});
test('日内交叉只沿用一个采样间隔内的报价；禁止跨天错配、窗口外重叠和旧版无时差校验缓存',async()=>{
 const p=(minute,v)=>({t:minute*60000,v});const a=[p(0,150),p(10,151)];
 const cross=(b,hours=24)=>C.crossIntraday('JPY','CNY',a,b,hours);
 assert.throws(()=>cross([p(5760,7),p(5775,7.2)]),/不足/);
 assert.throws(()=>cross([p(0,7),p(10,7.3),p(5760,7)]),/不足/);
 for(const [hours,step] of [[24,15],[168,30]]){
  const rows=cross([p(0,7),p(10+step,7.2),p(11+step,7.4)],hours);
  assert.equal(rows.length,3);near(rows.at(-1).rate,7.2/151);
 }
 const store=fakeStorage({'intraday.JPY.CNY.24':cross([p(0,7),p(10,7.3)])});
 await assert.rejects(service(store,async()=>{throw Error('offline')}).intraday({base:'JPY',quote:'CNY',hours:24}),/没有可用缓存/);
});
test('同日报价乱序保留请求期间已更新的缓存，后续新请求仍能更新',async()=>{
 const store=fakeStorage(),key='fawaz-pages';let release;const delay=new Promise(r=>release=r);
 const api=body=>service(store,async()=>({ok:true,json:async()=>body}));
 const body=USD=>({date:s.date,eur:{...s.rates,USD}});
 const old=api(delay).latest(key);await api(body(1.3)).latest(key);release(body(1.1));
 assert.equal((await old).value.rates.USD,1.3);assert.equal((await api(body(1.4)).latest(key,true)).value.rates.USD,1.4);
});

test('审查：十进制消差、极小值、除法、混合运算和边界舍入',()=>{
 for(const [expr,expected] of [['0.57-0.535',.035],['0.3-0.2-0.1',0],['0.1+0.2-0.3',0],['100000000000000-99999999999999.9',.1],['1÷3×3-1',0],['1÷-3+2÷3',.333333333333333],['1÷10000000000000÷1000',1e-16],['-0',0],['.2×-5÷-.5',2]])assert.equal(C.calculate(expr),expected,expr);
 assert.equal(C.convert(.035,'CNY','USD',s),.005);
 assert.equal(C.convert(1,'USD','JPY',{rates:{USD:1e-7,JPY:1e-9}}),.01);
 assert.throws(()=>C.calculate('1000000000000000+0.01'),/超出范围/);
 assert.throws(()=>C.calculate('1÷0.0'),/不能除以零/);
});
const pair={base:'USD',quote:'CNY'};
const chartBody=(start,values)=>({chart:{result:[{timestamp:values.map((_,i)=>start+900*i),indicators:{quote:[{close:values}]}}]}});
const okJSON=value=>({ok:true,json:async()=>value});
test('审查：同币对日内请求合并，跨运行环境迟到结果不覆盖新末点',async()=>{
 const store=fakeStorage(),args={...pair,hours:24};let release,calls=0;
 const delay=new Promise(r=>release=r),old=service(store,async()=>{calls++;return delay});
 const newer=service(store,async()=>okJSON(chartBody(1700000900,[6.71,6.73])));
 const a=old.intraday(args),b=old.intraday(args);const fresh=await newer.intraday(args);
 release(okJSON(chartBody(1700000000,[6.68,6.71])));
 const responses=await Promise.all([a,b]);assert.equal(calls,1);
 for(const r of responses)assert.deepEqual(plain(r.value),plain(fresh.value));
 assert.deepEqual(plain(store.get('intraday.USD.CNY.24')),plain(fresh.value));
 const offline=service(store,async()=>{throw Error('offline')});assert.equal((await offline.intraday(args)).value.at(-1).rate,6.73);
 assert.equal((await newer.intraday(args)).offline,false);
});
test('审查：日历史按截止日隔离，超时组件和离线读取使用各自窗口',async()=>{
 const store=fakeStorage(),a={...pair,days:30,end:'2026-12-22'},b={...a,end:'2026-12-01'};
 const svc=service(store,async url=>okJSON([{...pair,date:url.endsWith(a.end)?a.end:b.end,rate:7}]));
 await svc.history(a);await svc.history(b);
 const offline=service(store,async()=>{throw Error('offline')});
 for(const q of [a,b]){
  assert.equal((await offline.history(q)).value[0].date,q.end);
  store.set('rates.ecb.v2',{...s,date:q.end});
  assert.equal(offline.cachedWidget({...pair,days:30,minutes:60},'ecb',true).records[0].date,q.end);
 }
 await assert.rejects(offline.history({...a,end:'2026-12-23'}),/没有可用缓存/);
});
test('审查：受损索引不删业务键，合法历史缓存仍限制为60份',async()=>{
 const keep=['config.v1','settings.v1','widget.config.v1','rates.ecb.v2','history.ecb.USD.CNY.999','intraday.USD.USD.24','intraday.v2.JPY.CNY.24.bad'];
 const keys=Array.from({length:60},(_,i)=>'history.ecb.USD.CNY.30.'+new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10));
 const store=fakeStorage({'history.keys':[...keep,42,...keys,keys.at(-1)]});for(const k of [...keep,...keys])store.set(k,'kept');
 const end='2026-06-02';await service(store,async()=>okJSON([{...pair,date:end,rate:7}])).history({...pair,end,days:30});
 for(const k of keep)assert.equal(store.get(k),'kept',k);
 assert.equal(store.get('history.keys').length,60);assert.equal(store.get(keys[0]),null);assert.equal(store.get(keys[1]),'kept');
});
test('审查：拒绝倒序、重复、超期日内点；合法休市序列可在 App 与小组件离线使用',async()=>{
 const point=h=>({...pair,date:new Date(Date.UTC(2020,0,1,h)).toISOString(),rate:7});
 const store=fakeStorage({'rates.ecb.v2':s}),svc=service(store,async()=>{throw Error('offline')});
 for(const hours of [24,168]){
  const key='intraday.USD.CNY.'+hours,args={...pair,hours},widget={...pair,minutes:60,days:hours/24};
  for(const times of [[2,1],[0,0],[0,hours+1]]){
   store.set(key,times.map(point));await assert.rejects(svc.intraday(args),/没有可用缓存/);
   assert.equal(svc.cachedWidget(widget,'ecb',true).records.length,0);
  }
  store.set(key,[point(0),point(hours)]);assert.equal((await svc.intraday(args)).value.length,2);assert.equal(svc.cachedWidget(widget,'ecb',true).records.length,2);
 }
});
test('原有历史缓存仅在截止日可核对时离线复用，不删除旧记录',async()=>{
 const key='history.ecb.USD.CNY.30',args={...pair,days:30,end:s.date};
 const store=fakeStorage({[key]:[{...pair,date:s.date,rate:7}],'rates.ecb.v2':s});
 const svc=service(store,async()=>{throw Error('offline')});
 assert.ok((await svc.history(args)).offline);
 assert.equal(svc.cachedWidget({...pair,minutes:60,days:30},'ecb',true).records.length,1);
 await assert.rejects(svc.history({...args,end:'2026-01-03'}),/没有可用缓存/);
 assert.equal(store.get(key)[0].date,s.date);
});

test('金额显示保留固定小数和千分位，非零值只在舍入为零时显示有符号界限',()=>{
 for(const [digits,bound] of [[0,'1'],[2,'0.01'],[4,'0.0001'],[8,'0.00000001']]){
  const zero=digits?'0.'+'0'.repeat(digits):'0';
  assert.equal(C.formatMoney(0,digits),zero);
  assert.equal(C.formatMoney(-0,digits),zero);
  assert.equal(C.formatMoney(Number(bound)/3,digits),'<'+bound);
  assert.equal(C.formatMoney(-Number(bound)/3,digits),'>-'+bound);
  assert.equal(C.formatMoney(Number(bound)/2,digits),bound);
  assert.equal(C.formatMoney(-Number(bound)/2,digits),'-'+bound);
 }
 assert.equal(C.formatMoney(12345.6,2),'12,345.60');
 assert.equal(C.formatMoney(1e-16,2),'<0.01');
});
test('欧元地区检索不改变可见副标题、目录顺序和可用范围',()=>{
 for(const name of '德国 法国 意大利 西班牙 奥地利 比利时 保加利亚 克罗地亚 塞浦路斯 爱沙尼亚 芬兰 希腊 爱尔兰 拉脱维亚 立陶宛 卢森堡 马耳他 荷兰 葡萄牙 斯洛伐克 斯洛文尼亚 摩纳哥 梵蒂冈'.split(' ')){
  const [eur]=C.search(name,['EUR']);
  assert.equal(eur.code,'EUR',name);
  assert.equal(eur.region,'欧盟 欧元区 德国 法国 意大利 西班牙');
  assert.equal(C.search(name,['USD']).length,0,name);
 }
 assert.deepEqual(plain(C.search('兰',['NZD','EUR','PLN']).map(c=>c.code)),['EUR','NZD','PLN']);
});
test('输入上限 160：运算符和自动补零的小数点保留下一位空间，不生成死算式',()=>{
 const n158='10+'.concat('1+'.repeat(77),'1');
 const op=C.keyInput(n158,'+');
 assert.equal(op.length,159);assert.equal(C.keyInput(op,'×'),n158+'×');
 assert.equal(C.keyInput(op,'.'),op);
 const full=C.keyInput(op,'1');assert.equal(full.length,160);assert.equal(C.calculate(full),89);
 for(const key of ['+','-','×','÷','.','3'])assert.equal(C.keyInput(full,key),full);
 assert.equal(C.keyInput(n158+'1','+'),n158+'1');
 const decimal=C.keyInput(n158,'.');assert.equal(decimal,n158+'.');
 assert.equal(C.calculate(C.keyInput(decimal,'5')),88.5);
 const filled=C.keyInput('1+'.repeat(78),'.');
 assert.ok(filled.endsWith('+0.'));assert.equal(C.calculate(C.keyInput(filled,'5')),78.5);
});
test('平均值按十进制累加，恒定行情半分边界的均值与高低价一致',()=>{
 for(const length of [3,20,96,1095]){
  const stats=C.statistics(Array.from({length},()=>({rate:7.00005})));
  assert.equal(stats.average,stats.low);assert.equal(stats.average,stats.high);
  assert.equal(C.formatMoney(stats.average*100,2),'700.01');
 }
 for(const rates of [[.1,.2,.3],[.3,.2,.1]])assert.equal(C.statistics(rates.map(rate=>({rate}))).average,.2);
 assert.equal(C.statistics([{rate:1e-9},{rate:3e-9}]).average,2e-9);
});
test('Yahoo 兼容无元数据及 USD 腿的标准符号和别名，拒绝明示的币种、方向与粒度冲突',async()=>{
 const body=meta=>{const data=chartBody(1700000100,[7.1,7.2]);data.chart.result[0].meta=meta;return data};
 const full={symbol:'USDCNY=X',shortName:'USD/CNY',currency:'CNY',instrumentType:'CURRENCY',dataGranularity:'15m'};
 for(const meta of [undefined,{},full,{symbol:'CNY=X'},{...full,symbol:'CNY=X'},{...full,shortName:'USD / CNY'}]){
  assert.equal(C.parseYahoo(body(meta),'CNY','15m').length,2);
 }
 const reverse={symbol:'CNYUSD=X',shortName:'CNY/USD',currency:'USD'};
 for(const change of [reverse,{symbol:'USDJPY=X'},{shortName:'CNY/USD'},{currency:'USD'},{instrumentType:'EQUITY'},{dataGranularity:'30m'}]){
  assert.throws(()=>C.parseYahoo(body({...full,...change}),'CNY','15m'),/不符/);
 }
 assert.equal(C.parseYahoo(body({...full,dataGranularity:'30m'}),'CNY','30m').length,2);
 const store=fakeStorage();const svc=service(store,async()=>okJSON(body(reverse)));
 await assert.rejects(svc.intraday({...pair,hours:24}),/没有可用缓存/);
 assert.equal(store.get('intraday.USD.CNY.24'),null);
});
test('日内缓存仅接受 UTC ISO 毫秒格式，拒绝会被 Date.parse 自动归一的非法日期',()=>{
 const rows=(a,b)=>[a,b].map(date=>({...pair,date,rate:7}));
 const valid=rows('2024-02-29T23:59:59.999Z','2024-03-01T00:00:00.000Z');
 assert.deepEqual(plain(C.validateIntraday(valid,'USD','CNY',24)),valid);
 for(const date of ['2026-02-30T00:00:00.000Z','2026-03-02','2026-03-02T00:00:00','2026-03-02T00:00:00+00:00','2026-03-02T00:00:00Z']){
  assert.throws(()=>C.validateIntraday(rows(date,'2026-03-02T09:00:00.000Z'),'USD','CNY',24),/损坏/);
 }
});
