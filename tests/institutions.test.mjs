// 明确的合成结构夹具。真实访问及验证另见 scripts/live-data.mjs，不以夹具冒充官方响应。
import test from 'node:test';
import assert from 'node:assert/strict';
import {Core as C,plain,fakeStorage,service,fixture} from './helpers.mjs';
const safe=(values={},date='2026-01-02')=>`<table id="InfoTable"><tr>${['日期','美元','欧元','加元','英镑','澳元','日元','韩元','林吉特'].map(c=>`<th><!--comment-->${c}</th>`).join('')}</tr><tr>${[date,700,800,500,1000,400,5,20000,60].map((v,i)=>`<td>${i in values?values[i]:v}</td>`).join('')}</tr></table>`;
const val=(code,nominal,value)=>`<Valute ID="${code}"><CharCode>${code}</CharCode><Nominal>${nominal}</Nominal><Name> ignored </Name><Value>${value}</Value><VunitRate>ignored</VunitRate></Valute>`;
const cbr=(values={},date='02.01.2026')=>`<?xml version="1.0"?><ValCurs Date="${date}">${[['EUR',1,'100,0'],['USD',1,'80,0'],['CNY',1,'10,0'],['CAD',1,'50,0'],['GBP',1,'125,0'],['AUD',1,'40,0'],['JPY',100,'60,0'],['KRW',1000,'70,0'],['IDR',10000,'50,0']].map(([c,n,v])=>val(c,values[c]?.n??n,values[c]?.v??v)).join('')}</ValCurs>`;
const fed=(values={},headers=['Jan. 1','Jan. 2'],release='January 5, 2026')=>`<div>Release Date: ${release}</div><div>Rates in currency units per U.S. dollar except as noted by an asterisk</div><table class="statistics"><thead><tr>${['COUNTRY','CURRENCY',...headers].map(h=>`<th>${h}</th>`).join('')}</tr></thead>${[['*EMU MEMBERS',1.25],['*AUSTRALIA',.5],['*UNITED KINGDOM',1.5],['CANADA',1.6],['CHINA, P.R.',7],['JAPAN',150]].map(([c,v])=>`<tr><th>${c}</th><td>currency</td>${headers.map((h,i)=>`<td>${values[c]?.[i]??v}</td>`).join('')}</tr>`).join('')}</table><p>* U.S. dollars per currency unit.</p>`;
const eu=(values={},year=2026,month=1)=>({year,month,rates:[...Object.entries(fixture.rates).map(([isoA3Code,value])=>({isoA3Code,value:values[isoA3Code]??value})),{isoA3Code:'RUB',value:100}]});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('SAFE直接100外币兑CNY、间接100CNY兑外币及CNY pivot统一EUR=1',()=>{const s=C.parseSource('safe',safe());assert.equal(s.date,'2026-01-02');assert.equal(s.rates.EUR,1);near(s.rates.CNY,8);near(s.rates.USD,8/7);near(s.rates.JPY,160);near(s.rates.KRW,1600);near(s.rates.MYR,4.8);assert.equal(s.rates.RUB,undefined);assert.equal(Object.keys(s.rates).length,9);});
test('SAFE日期/头/数值变化拒绝，不倒填前一天缺失值，不执行远端脚本',()=>{for(const raw of [safe({},'2026-02-30'),safe({1:0}),safe({1:'-1'}),safe().replace('美元','未知币'),safe().replace('</table>','')])assert.throws(()=>C.parseSAFE(raw));assert.throws(()=>C.parseSAFE(safe({1:'-'})),/默认币种/);assert.throws(()=>C.parseSAFE(safe({2:'-'})),/欧元/);const raw=safe({6:'-'}).replace('</table>',safe().match(/<tr><td>[\s\S]*?<\/tr>/)[0].replace('2026-01-02','2026-01-01')+'</table>');assert.equal(C.parseSAFE(raw).rates.JPY,undefined);});
test('CBR Value卢布/ Nominal单位；100日元、1000韩元、10000印尼盾与EUR归一',()=>{const s=C.parseCBR(cbr());assert.equal(s.date,'2026-01-02');assert.equal(s.rates.EUR,1);near(s.rates.USD,1.25);near(s.rates.CNY,10);near(s.rates.CAD,2);near(s.rates.JPY,100*100/60);near(s.rates.KRW,100*1000/70);near(s.rates.IDR,20000);assert.ok(s.rates.RUB>0);});
test('CBR保留官方将来生效日，不使用查询日；坏日期/单位/值/重复/缺EUR/默认币拒绝',()=>{assert.equal(C.parseCBR(cbr({},'14.10.2026')).date,'2026-10-14');for(const raw of [cbr({},'31.02.2026'),cbr({JPY:{n:0}}),cbr({JPY:{n:1.5}}),cbr({EUR:{v:'NaN'}}),cbr().replace('</ValCurs>',val('USD',1,'80')+'</ValCurs>'),cbr().replace(/<Valute ID="EUR">.*?<\/Valute>/,''),cbr().replace(/<Valute ID="USD">.*?<\/Valute>/,''),cbr().replace('</ValCurs>','')])assert.throws(()=>C.parseCBR(raw));});
test('FED星号USD/外币倒数，其他外币/USD；只取同日，非周报发布日期',()=>{const s=C.parseFED(fed());assert.equal(s.date,'2026-01-02');assert.equal(s.rates.EUR,1);near(s.rates.USD,1.25);near(s.rates.CNY,8.75);near(s.rates.CAD,2);near(s.rates.AUD,2.5);near(s.rates.GBP,1.25/1.5);near(s.rates.JPY,187.5);});
test('FED年跨界、ND只取最近齐备列，非默认ND不回填；缺默认/坏数据拒绝',()=>{assert.equal(C.parseFED(fed({},['Dec. 31'],'January 5, 2026')).date,'2025-12-31');const s=C.parseFED(fed({'CANADA':[1.6,'ND']}));assert.equal(s.date,'2026-01-01');assert.equal(C.parseFED(fed({'JAPAN':[150,'ND']})).rates.JPY,undefined);for(const raw of [fed({'CANADA':['ND','ND']}),fed({'CANADA':[1.6,0]}),fed({},['Feb. 30'],'March 2, 2026'),fed().replace('Rates in currency units','unknown'),fed().replace('</table>',''),fed({'*EMU MEMBERS':[1.25,'x']})])assert.throws(()=>C.parseFED(raw));});
test('InforEuro每EUR官方月度会计汇率，日期适用月首、不伪造当日报价；目录不扩充',()=>{const s=C.parseInforEuro(eu({},2026,10));assert.equal(s.date,'2026-10-01');assert.equal(s.rates.EUR,1);assert.equal(s.rates.CNY,8.4);assert.ok(s.rates.RUB===undefined||s.rates.RUB>0);assert.ok(C.CURRENCIES.length>150);const request=C.inforEuroRequest(new Date('2026-10-13T15:54:54Z'));assert.match(request.url,/year=2026&month=10$/);});
test('InforEuro错误月份/无发布期/坏值/重复/非1EUR/缺默认币拒绝',()=>{const missing=eu();missing.rates=missing.rates.filter(r=>r.isoA3Code!=='CNY');for(const raw of [eu({},2026,13),eu({},1990,1),eu({USD:0}),eu({EUR:2}),{...eu(),rates:{code:5,message:'No rates published'}},{...eu(),rates:[...eu().rates,eu().rates[0]]},missing])assert.throws(()=>C.parseInforEuro(raw));});
for(const key of ['safe','fed','cbr','inforeuro'])test(key+'服务官方通路、独立缓存与离线回退、错误默认币不缓存、不串ECB',async()=>{
 const src=C.SOURCES.find(s=>s.key===key),period=C.inforEuroRequest();const raw={safe:safe(),fed:fed(),cbr:cbr(),inforeuro:eu({},period.year,period.month)}[key];const bad={safe:safe({1:'-'}),fed:fed({'CANADA':['ND','ND']}),cbr:cbr().replace(/<Valute ID="USD">.*?<\/Valute>/,''),inforeuro:{...raw,rates:Array.isArray(raw.rates)?raw.rates.filter(r=>r.isoA3Code!=='USD'):[]}}[key];
 const expected=C.parseSource(key,raw),store=fakeStorage({'rates.ecb.v2':fixture});let fail=false,requests=0;
 const svc=service(store,async url=>{requests++;assert.equal(url,key==='inforeuro'?period.url:src.url);return {ok:!fail,status:503,text:async()=>raw,json:async()=>raw.rates};});
 const r=await svc.latest(key);assert.equal(r.offline,false);assert.equal(r.source,key);assert.deepEqual(plain(r.value),plain(expected));assert.deepEqual(plain(store.get(src.cache)),plain(expected));assert.deepEqual(store.get('rates.ecb.v2'),fixture);await svc.latest(key);assert.equal(requests,1);
 store.remove(src.cache+'.fetchedAt');fail=true;assert.equal((await svc.latest(key)).offline,true);
 const empty=fakeStorage({'rates.ecb.v2':fixture});await assert.rejects(service(empty,async()=>({ok:false,status:503})).latest(key),/没有可用缓存/);assert.equal(empty.get(src.cache),null);
 await assert.rejects(service(fakeStorage(),async()=>({ok:true,text:async()=>bad,json:async()=>bad.rates})).latest(key),/默认币种/);
 const settings={...plain(C.normalizeSettings(null)),source:key};assert.deepEqual(plain(svc.saveSettings(settings)),settings);
});
test('来源key/cache唯一，ECB及BOC key/cache不改；新源全为官方域名不冒称Frankfurter',()=>{assert.equal(new Set(C.SOURCES.map(s=>s.key)).size,C.SOURCES.length);assert.equal(new Set(C.SOURCES.map(s=>s.cache)).size,C.SOURCES.length);assert.equal(C.SOURCES.find(s=>s.key==='ecb').cache,'rates.ecb.v2');assert.equal(C.SOURCES.find(s=>s.key==='boc').cache,'rates.boc.v1');for(const key of ['safe','fed','cbr','inforeuro'])assert.doesNotMatch(C.SOURCES.find(s=>s.key===key).url,/frankfurter/);});
test('InforEuro适用月改变，即使20秒内旧缓存也重取；失败明确离线保留旧适用日期',async()=>{const src=C.SOURCES.find(s=>s.key==='inforeuro'),period=C.inforEuroRequest();const previous=new Date(Date.UTC(period.year,period.month-2,1));const old=C.parseInforEuro(eu({},previous.getUTCFullYear(),previous.getUTCMonth()+1));const stamp=Date.now(),store=fakeStorage({[src.cache]:old,[src.cache+'.fetchedAt']:stamp});let calls=0;const svc=service(store,async()=>{calls++;return {ok:false,status:503}});const r=await svc.latest('inforeuro');assert.equal(calls,1);assert.equal(r.offline,true);assert.equal(r.value.date,old.date);assert.equal(r.fetchedAt,stamp);assert.match(r.warning,/连接失败.*缓存/);});
test('设置署名包含新增官方来源及链接，不再把所有央行误称经Frankfurter',async()=>{const {readFileSync}=await import('node:fs'),{root}=await import('./helpers.mjs');const html=readFileSync(root+'web/index.html','utf8');assert.doesNotMatch(html,/央行数据经 Frankfurter/);for(const domain of ['www.safe.gov.cn','www.federalreserve.gov','commission.europa.eu','www.cbr.ru'])assert.ok(html.includes('https://'+domain+'/'));});

test('机构原始标价以精确比率换算：正负半分、反向、直接与间接、非单位 Nominal 及星号',()=>{
 const raw=safe({1:670.02,2:714.13,3:466.21,8:62.251}).replace('日元','港元').replace('<td>5</td>','<td>85.475</td>');
 const snapshot=C.parseSAFE(raw);
 for(const s of [snapshot,C.validateSnapshot(plain(snapshot))]){
  assert.equal(C.convert(50,'CAD','CNY',s),233.105);
  assert.equal(C.formatMoney(C.convert(50,'CAD','CNY',s),2),'233.11');
  assert.equal(C.formatMoney(C.convert(-50,'CAD','CNY',s),2),'-233.11');
  assert.equal(C.convert(233.105,'CNY','CAD',s),50);
  assert.equal(C.formatMoney(C.convert(260,'HKD','CNY',s),2),'222.24');
  assert.equal(C.convert(100,'CNY','MYR',s),62.251);
 }
 const rub=C.parseCBR(cbr({EUR:{v:'91,1317'},JPY:{v:'66,21'}}));
 assert.equal(C.convert(50,'JPY','RUB',rub),33.105);
 const usd=C.parseFED(fed({'*EMU MEMBERS':[1.25,1.1085],'*AUSTRALIA':[.5,.6621]}));
 assert.equal(C.convert(50,'AUD','USD',usd),33.105);
});
test('机构精度表经服务与缓存 JSON 往返后保留；兼容无精度表的旧缓存，拒绝损坏和错配',async()=>{
 const raw=safe({2:714.13,3:466.21}),store=fakeStorage();
 const api=service(store,async()=>({ok:true,text:async()=>raw}));
 const first=await api.latest('safe');
 const key=C.SOURCE_MAP.get('safe').cache;
 const saved=plain(store.get(key));assert.deepEqual(saved,plain(first.value));
 const offline=service(fakeStorage({[key]:saved}),async()=>{throw Error('offline')});
 const r=await offline.latest('safe');assert.ok(r.offline);
 assert.equal(C.convert(50,'CAD','CNY',r.value),233.105);
 const legacy={date:saved.date,rates:saved.rates};assert.deepEqual(plain(C.validateSnapshot(legacy)),legacy);
 for(const wrong of [null,{},[],[1,2],['0','1'],['1','0'],['3','7'],['1e2','1'],['1'.repeat(129),'1']]){
  const bad=structuredClone(saved);bad.ratios.USD=wrong;assert.throws(()=>C.validateSnapshot(bad),/精度/);
 }
 const missing=structuredClone(saved);delete missing.ratios.CAD;
 assert.throws(()=>C.validateSnapshot(missing),/精度/);
});
test('CBR 和 InforEuro 只接纳目录内法币，非货币不进入快照或精度表',()=>{
 const xml=cbr().replace('</ValCurs>',val('XAU',1,'100')+val('BTC',1,'200')+'</ValCurs>');
 const data=eu();data.rates.push({isoA3Code:'BTC',value:1},{isoA3Code:'XAU',value:.2});
 for(const s of [C.parseCBR(xml),C.parseInforEuro(data)]){
  for(const code of ['XAU','BTC']){
   assert.equal(s.rates[code],undefined);
   assert.equal(s.ratios?.[code],undefined);
  }
  assert.ok(s.rates.RUB>0);
 }
});
