import test from 'node:test';
import assert from 'node:assert/strict';
import {Core,fixture,plain,service,loadTS,fakeStorage} from './helpers.mjs';
const config=plain(Core.widgetConfig());
const records=[7,7.2,6.8,7.1].map((rate,i)=>({rate,base:'USD',quote:'CNY',date:`2026-01-0${i+1}`}));
const latest=Object.entries(fixture.rates).map(([quote,rate])=>({quote,rate,base:'EUR',date:'2026-01-04'}));
const yahoo={chart:{result:[{timestamp:[1700000000,1700000900,1700001800],indicators:{quote:[{close:[7,7.2,6.8]}]}}]}};
test('小组件配置独立保存，拒绝无效值；互换按钮不会覆盖新货币对',async()=>{
 const storage=fakeStorage(),svc=service(storage,async()=>{});
 assert.deepEqual(plain(svc.readWidget()),{base:'USD',quote:'CNY',days:1,minutes:60});
 for(const invalid of [{base:'CNY'},{quote:'ZZZ'},{days:4},{minutes:42}])assert.throws(()=>svc.saveWidget({...config,...invalid}));
 const host={AppIntentManager:{register:x=>x},AppIntentProtocol:{AppIntent:1},Widget:{reloadAll(){}}};
 const swap=loadTS('app_intents.tsx',{scripting:host,'./service':svc}).exports.SwapExchangePair;
 await swap.perform('USD/CNY');await swap.perform('USD/CNY');
 assert.deepEqual(plain(svc.readWidget()),{...config,base:'CNY',quote:'USD'});
 assert.equal(storage.get('config.v1'),null);assert.equal(storage.get('settings.v1'),null);
});
test('六周期调用真实业务路径，报价和走势分别回退，缺报价不混源',async()=>{
 const store=fakeStorage();let offline=false;
 const api=service(store,async url=>({ok:!offline,status:503,json:async()=>url.includes('yahoo')?yahoo:url.includes('from=')?records:latest}));
 for(const {days,intraday} of Core.PERIODS){
  const data=await api.widgetData({...config,days},'ecb',true);
  assert.ok(Math.abs(data.rate-7)<1e-8);assert.equal(data.records.length,intraday?3:4);
 }
 offline=true;store.remove('rates.ecb.v2.fetchedAt');
 const fallback=await api.widgetData(config,'ecb',true);assert.ok(fallback.offline&&fallback.staleTrend);
 await assert.rejects(api.widgetData(config,'boc',true));
 const slow=service(store,()=>new Promise(()=>{}));
 assert.equal((await slow.widgetData(config,'ecb',true,false,5)).records.length,3);
 assert.equal(slow.cachedWidget({...config,base:'JPY'},'ecb',true).records.length,0);
});
async function render(family,rows){
 const host=Object.fromEntries(['Button','HStack','VStack','Text','SVG','Spacer','Image','RoundedRectangle'].map(x=>[x,x]));
 let done;const output=new Promise(r=>done=r);
 host.Widget={family,displaySize:{width:330},present:(view,options)=>done({view,options})};
 const React={createElement(type,props,...children){return typeof type==='function'?type({...props,children}):{type,props,children}}};
 const svc={readSettings:()=>({source:'ecb'}),readWidget:()=>config,widgetData:async(w,source,trend)=>{
  if(!rows)throw Error('offline');return {config:w,source,rate:7,date:fixture.date,records:trend?rows:[]};
 }};
 loadTS('widget.tsx',{scripting:host,'./app_intents':{SwapExchangePair:s=>s},'./core':Core,'./service':svc},{React});
 const {view,options}=await output;assert.equal(options.reloadPolicy.policy,'after');
 assert.equal(view.props.widgetBackground,'#1C1C1E');assert.equal(view.props.padding,undefined);
 assert.equal(view.props.frame.maxWidth,'infinity');assert.equal(view.props.frame.maxHeight,'infinity');
 const content=view.children[0];
 assert.deepEqual(plain(content.props.padding),{horizontal:family==='systemLarge'?18:14,vertical:11});
 if(rows&&family==='systemLarge')assert.equal(content.children[0].children[1].children[2].props.frame.height,6);
 assert.ok(Math.abs(+options.reloadPolicy.date-Date.now()-3600000)<1000);return JSON.stringify(view);
}
test('主屏三尺寸真实 JSX：圆滑蓝线、涨跌、金额表、缺数据提示',async()=>{
 const small=await render('systemSmall',records);assert.match(small,/7\.00/);assert.doesNotMatch(small,/svg|Button/);
 for(const f of ['systemMedium','systemLarge']){
  const text=await render(f,records);assert.match(text,/stroke-linejoin/);assert.match(text,/ Q\d/);assert.match(text,/\+1\.43%/);assert.match(text,/USD\/CNY/);
  assert.equal(text.includes('5,000 USD'),f==='systemLarge');assert.doesNotMatch(text,/NaN|Infinity/);
  const empty=await render(f,[]);assert.match(empty,/暂无走势/);assert.doesNotMatch(empty,/svg|0\.00%/);
  assert.match(await render(f,null),/暂无可用汇率/);
 }
});
