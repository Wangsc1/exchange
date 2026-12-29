// 复现 App 与桌面时间线共用持久化存储、但各自有独立在途请求的情况。
import test from 'node:test';
import assert from 'node:assert/strict';
import {Core,fixture,plain,service,loadTS,fakeStorage} from './helpers.mjs';
const pair={base:'USD',quote:'CNY'},config=plain(Core.widgetConfig());
const latest=Object.entries(fixture.rates).map(([quote,rate])=>({quote,rate,base:'EUR',date:fixture.date}));
const ok=x=>({ok:true,json:async()=>x});
const yahoo=(price=6.675)=>({chart:{result:[{timestamp:[1798557300,1798558200,1798559100],indicators:{quote:[{close:[6.67,6.672,price]}]}}]}});
function gate(){let release;const promise=new Promise(resolve=>release=resolve);return {promise,release};}

test('同一历史窗口迟到的较短日线和同日旧修订不覆盖新值，后续修订可正常生效',async()=>{
 const args={...pair,days:30,end:'2026-12-29'};
 const rows=[27,28,29].map((n,i)=>({...pair,date:'2026-12-'+n,rate:6.67+i*.001}));
 for(const shorter of [true,false]){
  const store=fakeStorage(),a=gate();
  const late=service(store,async()=>{await a.promise;return ok(shorter?rows.slice(0,2):rows)}).history(args);
  const revised=plain(rows);revised[2].rate=6.8;
  const fast=await service(store,async()=>ok(revised)).history(args);a.release();
  const result=await late;
  assert.deepEqual(plain(result.value),plain(fast.value));assert.equal(result.offline,shorter);
  assert.deepEqual(plain(store.get('history.ecb.USD.CNY.30.2026-12-29')),revised);
  assert.deepEqual(plain((await service(store,async()=>ok(rows)).history(args)).value),rows);
 }
});

test('日内相同时间的旧请求不能覆盖后发修订，后续请求仍可修改同一根柱',async()=>{
 for(const hours of [24,168]){
  const store=fakeStorage(),a=gate();const args={...pair,hours};
  const old=service(store,async()=>{await a.promise;return ok(yahoo(6.673))}).intraday(args);
  await service(store,async()=>ok(yahoo())).intraday(args);a.release();
  assert.equal((await old).value.at(-1).rate,6.675);
  assert.equal(store.get('intraday.USD.CNY.'+hours).at(-1).rate,6.675);
  assert.equal((await service(store,async()=>ok(yahoo(6.68))).intraday(args)).value.at(-1).rate,6.68);
 }
});

test('同批桌面：先成功后失败或超时，核对同源同币对已确认的报价和走势，不续期',async()=>{
 for(const mode of ['trend','quote','both','timeout']){
  const store=fakeStorage(),a=gate();
  const slow=service(store,async url=>{
   const graph=url.includes('yahoo');
   if(mode==='timeout'||mode==='both'||mode===(graph?'trend':'quote')){await a.promise;throw Error('offline')}
   return ok(graph?yahoo():latest);
  });
  const quick=service(store,async url=>ok(url.includes('yahoo')?yahoo():latest));
  const pending=slow.widgetData(config,'ecb',true,false,mode==='timeout'?60:8000);
  const fresh=await quick.widgetData(config,'ecb',true);if(mode!=='timeout')a.release();
  const result=await pending;a.release();
  assert.equal(result.offline,false,mode);assert.equal(result.staleTrend,false,mode);
  assert.deepEqual(plain(result.records),plain(fresh.records));assert.equal(result.retryMinutes,undefined);
  assert.equal(slow.lastDayIssue(config,'ecb'),undefined);
  // 另一次独立刷新没有新的并发确认，不能沿用桌面旧收据报成功。
  const failure=await service(store,async()=>{throw Error('offline')}).widgetData(config,'ecb',true);
  assert.equal(failure.staleTrend,true);assert.equal(failure.retryMinutes,5);
 }
});

test('并发的另一来源、另一方向或已被修改的走势不能使本轮灰点恢复',async()=>{
 for(const kind of ['source','pair','mutated']){
  const store=fakeStorage(),a=gate();
  const pending=service(store,async url=>{if(url.includes('yahoo')){await a.promise;throw Error('offline')}return ok(latest)}).widgetData(config,'ecb',true);
  await service(store,async url=>ok(url.includes('yahoo')?yahoo():latest)).widgetData(kind==='pair'?{...config,quote:'JPY'}:config,kind==='source'?'boc':'ecb',true);
  if(kind==='mutated')store.get('intraday.USD.CNY.24')[0].rate=6.7;
  a.release();const r=await pending;assert.ok(r.staleTrend||!r.records.length,kind);assert.equal(r.retryMinutes,5);
 }
});

test('24 时详情占用主站时，手刷共用同一快速备用请求，不等到超时',async()=>{
 const store=fakeStorage(),a=gate(),hosts=[];
 const fetch=async url=>{if(!url.includes('yahoo'))return ok(latest);hosts.push(new URL(url).hostname);if(url.includes('query1.'))await a.promise;return ok(yahoo())};
 const api=loadTS('service.ts',{'./core':Core,scripting:{fetch}},{Storage:store,setTimeout:(fn,ms)=>setTimeout(fn,ms/50),clearTimeout}).exports;
 const detail=api.intraday({...pair,hours:24});const manual=await api.widgetData(config,'ecb',true,true,15000);
 a.release();assert.deepEqual(hosts,['query1.finance.yahoo.com','query2.finance.yahoo.com']);
 assert.equal(manual.records.length,3);assert.equal(manual.staleTrend,false);assert.deepEqual(plain(manual.records),plain((await detail).value));
});

test('开放源等待另一实例已发出的请求，成功/失败均只访问一次且不突破限频',async()=>{
 for(const failure of [false,true])for(const seeded of [false,true]){
  const key=Core.SOURCE_MAP.get('er').cache,store=fakeStorage(seeded?{[key]:fixture}:{}),a=gate();let count=0;
  const fetch=async()=>{count++;await a.promise;if(failure)throw Error('network');return ok({result:'success',base_code:'EUR',time_last_update_unix:Date.parse('2026-12-29')/1000,rates:fixture.rates})};
  const first=service(store,fetch),second=service(store,fetch);
  const results=Promise.allSettled([first.latest('er'),second.latest('er',true)]);a.release();
  for(const item of await results){
   if(failure&&!seeded){assert.equal(item.status,'rejected');assert.match(item.reason.message,/没有可用缓存/)}
   else{assert.equal(item.status,'fulfilled');assert.equal(item.value.offline,failure);if(!failure)assert.equal(item.value.value.date,'2026-12-29')}
  }
  await second.latest('er').catch(()=>{});assert.equal(count,1);assert.equal(store.get(key+'.inFlight'),null);
 }
});

test('真实 JSX：24 时首次离线无快照也申请一次提前重试，限频和缺币不盲目重试；非零小额不显示零',async()=>{
 const store=fakeStorage(),prefs={...config,minutes:180};let now=Date.now();class Clock extends Date{static now(){return now}}
 const api=fetch=>loadTS('service.ts',{'./core':Core,scripting:{fetch}},{Storage:store,Date:Clock,setTimeout,clearTimeout}).exports;
 async function render(svc,family='systemMedium'){
  let done;const promise=new Promise(resolve=>done=resolve);
  const host=Object.fromEntries(['Button','HStack','VStack','Text','SVG','Spacer','Image','RoundedRectangle'].map(x=>[x,x]));
  host.Widget={family,displaySize:{width:family==='systemSmall'?164:349,height:family==='systemLarge'?366:164},present:(view,options)=>done({view,minutes:Math.round((+options.reloadPolicy.date-now)/60000)})};
  const React={createElement(type,props,...children){return typeof type==='function'?type({...props,children}):{type,props,children}}};
  loadTS('widget.tsx',{scripting:host,'./app_intents':{SwapExchangePair:s=>s,SetExchangePeriod:s=>s},'./core':Core,'./service':svc},{React,Date:Clock});return promise;
 }
 const cold=api(async()=>{throw Error('offline')});cold.saveWidget(prefs);
 const first=await render(cold);assert.equal(first.minutes,5);assert.match(JSON.stringify(first.view),/暂无可用汇率/);assert.equal(cold.lastDayIssue(prefs,'ecb'),'汇率源异常');
 now+=300000;assert.equal((await render(cold)).minutes,180);
 now+=180*60000;assert.equal((await render(api(async()=>({ok:false,status:429})))).minutes,180);
 const good=api(async url=>ok(url.includes('yahoo')?yahoo():latest));assert.equal((await render(good)).minutes,180);assert.equal(good.lastDayIssue(prefs,'ecb'),undefined);
 good.saveWidget({...prefs,quote:'BTC'});assert.equal((await render(good)).minutes,180);
 good.saveSettings({...good.readSettings(),source:'fawaz-pages'});
 const small=api(async url=>ok(url.includes('yahoo')?yahoo():{date:fixture.date,eur:{...fixture.rates,BTC:.00002}}));
 for(const family of ['systemSmall','systemMedium','systemLarge'])assert.match(JSON.stringify((await render(small,family)).view),/"<0\.01"/);
});
