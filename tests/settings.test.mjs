import test from 'node:test';
import assert from 'node:assert/strict';
import {Core as C,fixture,plain,service,fakeStorage,root} from './helpers.mjs';
import {existsSync,readFileSync} from 'node:fs';
const raws={ecb:Object.entries(fixture.rates).map(([quote,rate])=>({date:fixture.date,base:'EUR',quote,rate})),er:{result:'success',base_code:'EUR',time_last_update_unix:Date.parse(fixture.date)/1000,rates:fixture.rates},'fawaz-cdn':{date:fixture.date,eur:Object.fromEntries(Object.entries(fixture.rates).map(([k,v])=>[k.toLowerCase(),v]))},float:Object.fromEntries(Object.entries(fixture.rates).filter(([k])=>k!=='EUR').map(([code,rate])=>[code.toLowerCase(),{code,date:fixture.date,rate:String(rate)}]))};for(const k of ['boc','bdi','nbp','cbkkw','lb','nbu','boe','amcm','mas'])raws[k]=raws.ecb;raws['fawaz-pages']=raws['fawaz-cdn'];
for(const src of C.SOURCES.filter(s=>s.key in raws))test(src.key+'真实接口形态夹具、仅法币、缺默认币拒绝、独立缓存回退',async()=>{const raw=structuredClone(raws[src.key]);if(src.key.startsWith('fawaz')){raw.eur.btc=123;const withBtc=plain(C.parseSource(src.key,raw));assert.equal(withBtc.rates.BTC,123);delete withBtc.rates.BTC;assert.deepEqual(withBtc,fixture);delete raw.eur.btc}if(src.key==='er'){raw.rates.BTC=5}assert.deepEqual(plain(C.parseSource(src.key,raw)),fixture);const bad=structuredClone(raw);if(Array.isArray(bad))bad.splice(bad.findIndex(r=>r.quote==='USD'),1);else if(src.key==='er')delete bad.rates.USD;else if(src.key==='float')delete bad.usd;else delete bad.eur.usd;assert.throws(()=>C.parseSource(src.key,bad),/默认币种/);let fail=false;const storage=fakeStorage();const svc=service(storage,async url=>{assert.equal(url,src.url);return {ok:!fail,status:503,json:async()=>raw}});const r=await svc.latest(src.key);assert.equal(r.offline,false);assert.ok(r.fetchedAt);assert.deepEqual(plain(storage.get(src.cache)),fixture);storage.remove(src.cache+'.fetchedAt');storage.remove(src.cache+'.attemptAt');fail=true;assert.equal((await svc.latest(src.key)).offline,true);await assert.rejects(service(fakeStorage(),async()=>({ok:true,json:async()=>bad})).latest(src.key),/没有可用缓存.*默认币种/);});
test('切换源不能串用ECB缓存，限频不重复请求',async()=>{const storage=fakeStorage({'rates.ecb.v2':fixture});await assert.rejects(service(storage,async()=>({ok:false,status:503})).latest('er'),/没有可用缓存/);storage.remove('rates.er.v1.attemptAt');let n=0;const svc=service(storage,async()=>{n++;return {ok:true,json:async()=>raws.er}});await svc.latest('er');await svc.latest('er');assert.equal(n,1);assert.notEqual(C.SOURCES[0].cache,C.SOURCES[2].cache);});
test('设置默认、损坏恢复、逐字段校验、独立持久化',()=>{const store=fakeStorage({'settings.v1':{decimals:99},'config.v1':C.normalizeConfig(null)});const svc=service(store,async()=>{});const defaults=plain(C.normalizeSettings(null));assert.deepEqual(plain(svc.readSettings()),defaults);const reordered={decimals:8,defaultAmount:10000,source:'float',showSource:false,symbols:false};assert.deepEqual(plain(svc.saveSettings(reordered)),reordered);assert.equal(svc.readConfig().amount,100);assert.equal(svc.readSettings().decimals,8);assert.throws(()=>svc.saveSettings({...reordered,defaultAmount:99}));assert.throws(()=>svc.saveSettings({...reordered,symbols:1}));assert.equal(C.normalizeSettings({}).source,'ecb');});
test('更新实现彻底删除且版本三处同步',()=>{assert.equal(existsSync(root+'update.ts'),false);for(const f of ['service.ts','index.tsx'])assert.doesNotMatch(readFileSync(root+f,'utf8'),/checkUpdate|installedVersion|installUpdate/);const manifest=JSON.parse(readFileSync(root+'version.json'));assert.equal(manifest.version,C.VERSION);assert.equal(JSON.parse(readFileSync(root+'script.json')).version,C.VERSION);assert.ok(!manifest.files.includes('update.ts'));});

test('开放端点失败也遵守一小时限频，不串用缓存',async()=>{let n=0;const store=fakeStorage();const svc=service(store,async()=>{n++;return {ok:false,status:429}});await assert.rejects(svc.latest('er'),/没有可用缓存/);await assert.rejects(svc.latest('er'),/限频/);assert.equal(n,1);});
test('旧0-8小数位读取保存兼容，默认仍2',()=>{assert.equal(C.normalizeSettings(null).decimals,2);for(let decimals=0;decimals<=8;decimals++){const value={...plain(C.normalizeSettings(null)),decimals};const svc=service(fakeStorage({'settings.v1':value}),async()=>{});assert.equal(svc.readSettings().decimals,decimals);assert.equal(svc.saveSettings(value).decimals,decimals);}});

test('Frankfurter 混合日期只取最新日，不用旧报价补齐缺失的默认或可选币种',()=>{
 const old=raws.ecb.map(row=>({...row,date:'2025-12-31',rate:row.quote==='USD'?1.5:row.rate}));
 const current=raws.ecb.filter(row=>row.quote!=='CHF');
 const mixed=[...old.slice(0,3),...current,...old.slice(3),{...current[0],quote:'XAU'}];
 for(const key of ['ecb','boc','bdi','nbp','cbkkw','lb','nbu','boe','amcm','mas']){
  const snapshot=C.parseSource(key,mixed);
  assert.equal(snapshot.date,fixture.date);
  assert.equal(snapshot.rates.USD,fixture.rates.USD);
  assert.equal(snapshot.rates.CHF,undefined);
  assert.equal(snapshot.rates.XAU,undefined);
  const missing=mixed.filter(row=>row.date!==fixture.date||row.quote!=='USD');
  assert.throws(()=>C.parseSource(key,missing),/缺少默认币种/);
 }
});
