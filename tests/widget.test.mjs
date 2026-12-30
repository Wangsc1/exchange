import test from 'node:test';
import assert from 'node:assert/strict';
import {Core,fixture,plain,service,loadTS,fakeStorage,ts} from './helpers.mjs';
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
const families=['systemSmall','systemMedium','systemLarge'];
const sizes={systemSmall:{width:164,height:164},systemMedium:{width:349,height:164},systemLarge:{width:349,height:366}};
function nodes(view,type){
 if(!view||typeof view!=='object')return [];
 if(Array.isArray(view))return Array.from(view).flatMap(n=>nodes(n,type));
 return [...(view.type===type?[view]:[]),...nodes(view.children,type)];
}
async function render(family,rows,settings={},days=1,offline=false,displaySize=sizes[family],staleTrend=false,reverse=false){
 const host=Object.fromEntries(['Button','HStack','VStack','Text','SVG','Spacer','Image','RoundedRectangle'].map(x=>[x,x]));
 let done;const output=new Promise(r=>done=r);
 host.Widget={family,displaySize,present:(view,options)=>done({view,options})};
 const React={createElement(type,props,...children){return typeof type==='function'?type({...props,children}):{type,props,children}}};
 let requested;
 const svc={readSettings:()=>({...Core.normalizeSettings(null),...settings}),readWidget:()=>({...config,days,...(reverse?{base:'CNY',quote:'USD'}:{})}),widgetData:async(w,source,trend)=>{
  requested={days:w.days,trend};
  if(!rows)throw Error('offline');return {snapshot:fixture,config:w,source,offline,staleTrend,rate:reverse?1/7:7,date:fixture.date,records:trend?rows:[]};
 }};
 loadTS('widget.tsx',{scripting:host,'./app_intents':{SwapExchangePair:s=>s,SetExchangePeriod:s=>'period:'+s},'./core':Core,'./service':svc},{React});
 const {view,options}=await output;assert.equal(options.reloadPolicy.policy,'after');
 assert.deepEqual(requested,{days,trend:true});
 const bg=plain(view.props.widgetBackground);
 assert.equal(bg.light,'#FFFFFF');
 assert.deepEqual(bg.dark,{
  gradient:[{color:'#313131',location:0},{color:'#0C0C0C',location:1}],
  startPoint:{x:0,y:0},endPoint:{x:1,y:1}
 });
 assert.equal(view.props.padding,undefined);
 assert.equal(view.props.frame.maxWidth,'infinity');assert.equal(view.props.frame.maxHeight,'infinity');
 const face=view.children[0],small=family==='systemSmall',large=family==='systemLarge';
 if(rows){
  assert.equal(face.type,'VStack');assert.equal(face.props.padding,undefined);
  const [header,money,plot,footer]=face.children;
  const pair=small?header:header.children[0];
  assert.equal(pair.type,'Button');assert.equal(pair.props.intent,reverse?'CNY/USD':'USD/CNY');
  assert.equal(nodes(view,'Button').length,small?1:4);
  const capsule=pair.children[0];
  assert.deepEqual(plain(capsule.props.background.props.fill),{light:'#F2F2F4',dark:'#3A3A3C'});
  assert.equal(capsule.children[1].props.systemName,'arrow.left.arrow.right');
  assert.deepEqual(nodes(capsule,'Text').map(t=>t.children[0]),pair.props.intent.split('/'));
  for(const item of capsule.children)assert.deepEqual(plain(item.props.foregroundStyle),{light:'#000000',dark:'#D1D1D6'});
  const amounts=nodes(money,'Text').slice(0,2);assert.equal(amounts.length,2);
  for(const item of amounts){
   assert.deepEqual(plain(item.props.foregroundStyle),{light:'#1C1C1E',dark:'#FFFFFF'});
   assert.equal(item.props.font,small?(displaySize.width<155?16:18):large?24:21);
   assert.equal(item.props.fontWeight,'bold');assert.match(item.children[0],/^[0-9,.]+$/);
  }
  assert.equal(capsule.children[1].props.font,large?11:10);
  assert.deepEqual(plain(nodes(money,'Image')[0].props),plain(capsule.children[1].props));
  assert.equal(capsule.props.frame.height,large?28:24);
  if(!small){
   const periods=header.children.at(-1);
   assert.equal(periods.props.frame.height,capsule.props.frame.height);
   assert.equal(periods.props.padding,undefined);
   for(const b of nodes(periods,'Button'))assert.equal(b.children[0].props.frame.height+4,capsule.props.frame.height);
  }
  assert.doesNotMatch(JSON.stringify(face).replace('国家外汇管理局 · 人民币中间价',''),/1 (USD|CNY) =|汇率详情|美元|人民币|¥|\$/);
  const chart=small?plot:plot.children[0];
  assert.equal(chart.props.frame.width,displaySize.width);assert.ok(chart.props.frame.height>=18);
  if(rows.length>1){
   assert.equal(chart.type,'SVG');const svg=chart.props.code;
   assert.match(svg,/d="M0\.00,/);assert.ok(svg.includes(`${displaySize.width}.00,`));
   assert.match(svg,/stroke="#ef2c73"/);assert.doesNotMatch(svg,/<circle|NaN|Infinity/);
   assert.equal(svg.includes('stroke-dasharray'),large);
   if(large)assert.equal(nodes(plot,'Text').length,5);
  }else assert.equal(chart.children[0],'暂无走势');
  assert.doesNotMatch(JSON.stringify(face),/缓存/);
  const dots=nodes(small?footer:money,'RoundedRectangle');
  assert.equal(dots.length,settings.showSource===false?0:1);
  if(dots.length){
   const caption=small?footer.children[0]:money.children.at(-1);
   assert.deepEqual(caption.children.map(x=>x.type),['RoundedRectangle','Text']);
   assert.equal(dots[0].props.frame.width,5);
   const expected=offline||staleTrend||rows.length<2?{light:'#656569',dark:'#B0B0B3'}:'#ef2c73';
   assert.deepEqual(plain(dots[0].props.fill),expected);
  }
  if(small){assert.doesNotMatch(JSON.stringify(face),/最高|最低|平均|涨跌|period:/);}
  else{
   assert.equal(header.type,'HStack');assert.deepEqual(nodes(header,'Button').slice(1).map(b=>b.props.intent),['period:1','period:7','period:30']);
   assert.equal(footer.type,'HStack');assert.deepEqual(nodes(footer,'VStack').map(cell=>cell.children[0].children[0]),['最高','最低','平均','涨跌']);
   assert.equal(nodes(footer,'RoundedRectangle').length,3);
  }
  const used=(small?24:header.props.frame.height)+money.props.frame.height+chart.props.frame.height+
   (footer?.props.frame.height??0)+(large&&rows.length>1?19:0)+(footer?3:2)*face.props.spacing;
  assert.equal(displaySize.height-used,small?24:large?34:22);
 }
 assert.ok(Math.abs(+options.reloadPolicy.date-Date.now()-3600000)<1000);return JSON.stringify(view);
}
test('主屏三尺寸真实 JSX：深浅色共用无端点标记的玫红曲线、涨跌、详情统计、缺数据提示',async()=>{
 for(const f of families){
  const text=await render(f,records);assert.match(text,/stroke-linejoin/);assert.ok(text.includes('#ef2c73'));assert.doesNotMatch(nodes(JSON.parse(text),'SVG')[0].props.code,/#d1d1d6/i);assert.match(text,/linearGradient/);assert.doesNotMatch(text,/<circle/);assert.match(text,/ Q\d/);if(f!=='systemSmall')assert.match(text,/\+1\.43%/);assert.match(text,/USD\/CNY/);
  assert.ok(!text.includes('5,000 USD'));assert.equal(text.includes('涨跌'),f!=='systemSmall');assert.doesNotMatch(text,/NaN|Infinity/);
  const empty=await render(f,[]);assert.match(empty,/暂无走势/);assert.doesNotMatch(empty,/svg|0\.00%/);
  assert.match(await render(f,null),/暂无可用汇率/);
 }
});

test('三尺寸按设置换算，移除单位汇率，统计与详情同口径且涨跌不随金额缩放',async()=>{
 for(const family of ['systemSmall','systemMedium','systemLarge']){
  const text=await render(family,records,{defaultAmount:1000,decimals:4,symbols:false,showSource:false});
  for(const s of ['1,000','7,000.0000'])assert.ok(text.includes(s),s);
  assert.doesNotMatch(text,/欧洲央行|Yahoo|人民币 ¥/);
  if(family!=='systemSmall'){
   for(const s of ['最高','7,200.0000','最低','6,800.0000','平均','7,025.0000','涨跌','+1.4286%'])assert.ok(text.includes(s),s);
   assert.equal(text.split('+1.4286%').length,2);
  }
 }
 const one=await render('systemLarge',records.slice(0,1),{defaultAmount:1,decimals:0});
 assert.ok(one.includes('欧洲央行 ECB'));assert.doesNotMatch(await render('systemSmall',records),/人民币|¥/);assert.doesNotMatch(one,/\d%/);
});

test('中大号走势仅显示周期，报价来源仍可见',async()=>{
 for(const family of ['systemMedium','systemLarge'])for(const {days,label} of Core.PERIODS){
  const text=await render(family,records,{},days);
  assert.ok(text.includes(JSON.stringify(days===1?'24小时':label)));
  for(const [d,title] of [[1,'24小时'],[7,'7天'],[30,'1月']]){
   assert.ok(text.includes(JSON.stringify(title)));assert.equal(text.split(JSON.stringify('period:'+d)).length,2);
  }
  assert.equal(text.split('#C51D5B').length,[1,7,30].includes(days)?2:1);assert.doesNotMatch(text,/· Yahoo|· ECB/);assert.match(text,/欧洲央行 ECB/);
 }
});

test('周期按钮只修改独立小组件周期，保持互换方向、刷新间隔及主页配置',async()=>{
 const storage=fakeStorage(),svc=service(storage,async()=>{});let reloads=0;
 const host={AppIntentManager:{register:x=>x},AppIntentProtocol:{AppIntent:1},Widget:{reloadAll(){reloads++}}};
 const action=loadTS('app_intents.tsx',{scripting:host,'./service':svc}).exports.SetExchangePeriod;
 const initial={base:'JPY',quote:'USD',days:365,minutes:120};svc.saveWidget(initial);
 for(const days of [7,30,1]){
  await action.perform(String(days));assert.deepEqual(plain(svc.readWidget()),{...initial,days});
 }
 await action.perform('365');assert.equal(svc.readWidget().days,1);assert.equal(reloads,3);
 assert.equal(storage.get('config.v1'),null);assert.equal(storage.get('settings.v1'),null);
});

test('全部报价源在三种小屏尺寸保留名称和机构缩写，只省略 Frankfurter 前缀',async()=>{
 const mismatches=[];
 for(const source of Core.SOURCES){
  const expected=source.name.replace(/^Frankfurter · /,'');
  for(const [family,width,height] of [['systemSmall',141,141],['systemMedium',292,141],['systemLarge',292,311]]){
   const view=JSON.parse(await render(family,records,{source:source.key},1,false,{width,height}));
   const row=view.children[0].children[family==='systemSmall'?3:1];
   const label=nodes(row,'Text').at(-1).children[0];
   if(label!==expected)mismatches.push({family,expected,label});
  }
 }
 assert.deepEqual(mismatches,[]);
});
test('三尺寸保留来源左侧圆点，以灰色表示报价或走势异常，切换状态不改变布局或重复周期',async()=>{
 for(const family of families){
  const text=await render(family,records);
  assert.ok(text.includes('"欧洲央行 ECB"'));assert.doesNotMatch(text,/数据 |1月2日/);
  if(family==='systemLarge'){assert.match(text,/1\/01/);assert.match(text,/1\/04/);}
  for(const [offline,stale] of [[true,false],[false,true],[true,true]]){
   const fallback=await render(family,records,{},1,offline,sizes[family],stale);
   assert.equal(fallback.replace('"fill":{"light":"#656569","dark":"#B0B0B3"}','"fill":"#ef2c73"'),text);
   assert.doesNotMatch(await render(family,records,{showSource:false},1,offline,sizes[family],stale),/欧洲央行|缓存/);
  }
 }
});
test('24 时和 7 天走势不等待报价，正常重复行情不判为回退，日线仍以报价日截止',async()=>{
 for(const days of [1,7,30]){
  const calls=[];let release;
  const gate=new Promise(resolve=>{release=resolve});
  const svc=service(fakeStorage(),async url=>{
   calls.push(url);
   if(!url.includes('yahoo')&&!url.includes('from='))await gate;
   return {ok:true,json:async()=>url.includes('yahoo')?yahoo:url.includes('from=')?records:latest};
  });
  const pending=svc.widgetData({...config,days},'ecb',true);
  const early=calls.slice();release();const data=await pending;
  assert.equal(early.some(url=>url.includes('yahoo')),days!==30);
  assert.equal(early.some(url=>url.includes('from=')),false);
  if(days===30)assert.ok(calls.some(url=>url.includes('to='+data.date)));
  const again=await svc.widgetData({...config,days},'ecb',true);
  assert.deepEqual(again.records,data.records);assert.ok(!again.offline&&!again.staleTrend);
 }
});
test('报价等待期间走势失败不影响金额，超时仅回退当前周期，重新成功后清除异常',async()=>{
 let mode='ok';const svc=service(fakeStorage(),async url=>{
  if(!url.includes('yahoo')){await new Promise(r=>setImmediate(r));return {ok:true,json:async()=>latest};}
  if(mode==='error')throw Error('offline');
  if(mode==='slow')return new Promise(()=>{});
  return {ok:true,json:async()=>yahoo};
 });
 const fresh=await svc.widgetData(config,'ecb',true);
 mode='error';const missed=await svc.widgetData({...config,days:7},'ecb',true,true);
 assert.equal(missed.records.length,0);assert.equal(missed.rate,fresh.rate);assert.equal(missed.offline,false);
 const fallback=await svc.widgetData(config,'ecb',true);assert.ok(fallback.staleTrend&&!fallback.offline);
 mode='ok';const recovered=await svc.widgetData(config,'ecb',true);assert.ok(!recovered.staleTrend&&!recovered.offline);
 mode='slow';const timeout=await svc.widgetData(config,'ecb',true,false,10);
 assert.ok(timeout.staleTrend&&!timeout.offline);assert.deepEqual(timeout.records,fresh.records);
 assert.equal(svc.lastDayIssue(config,'ecb'),'走势超时');
});
test('24 时主站阻塞时提前走 15 分钟备用行情，首个有效结果胜出，迟到响应不改写缓存',async()=>{
 const store=fakeStorage(),urls=[];let release;
 const stalled=new Promise(r=>release=r);
 const fetch=async url=>{
  if(!url.includes('yahoo'))return {ok:true,json:async()=>latest};
  urls.push(url);
  if(url.includes('query1.'))return stalled;
  const body=plain(yahoo),r=body.chart.result[0];
  r.timestamp.unshift(r.timestamp[0]-172800);r.indicators.quote[0].close.unshift(5);
  return {ok:true,json:async()=>body};
 };
 // 按比例缩短备用请求和组件截止计时，不改变两者的先后顺序。
 const svc=loadTS('service.ts',{'./core':Core,scripting:{fetch}},{Storage:store,setTimeout:(fn,ms)=>setTimeout(fn,ms/100),clearTimeout}).exports;
 const result=await svc.widgetData(config,'ecb',true);
 const late=plain(yahoo);late.chart.result[0].indicators.quote[0].close[2]=6.99;
 release({ok:true,json:async()=>late});await new Promise(r=>setImmediate(r));
 assert.equal(urls.length,2);assert.match(urls[1],/query2.*interval=15m&range=5d/);
 assert.equal(result.records.length,3);assert.ok(!result.staleTrend&&!result.offline);
 assert.deepEqual(plain(store.get('intraday.USD.CNY.24')),plain(result.records));
});
test('24 时：05:32 同价末点被 05:30 收盘柱确认，详情与组件均在线，保留原始时间',async()=>{
 const t=Date.parse('2025-12-26T05:30:00+08:00')/1000;
 for(const reverse of [false,true]){
  const w=reverse?{...config,base:'CNY',quote:'USD'}:config;
  const key=`intraday.${w.base}.${w.quote}.24`,store=fakeStorage();let end=t+120,requests=0;
  const svc=service(store,async url=>{
   if(!url.includes('yahoo'))return {ok:true,json:async()=>latest};
   requests++;const body=plain(yahoo);body.chart.result[0].timestamp=[t-3600,t-900,end];
   return {ok:true,json:async()=>body};
  });
  const cached=await svc.widgetData(w,'ecb',true);end=t;
  const detail=await svc.intraday({base:w.base,quote:w.quote,hours:24});
  assert.equal(detail.offline,false);assert.equal(detail.warning,'');
  const fresh=await svc.widgetData(w,'ecb',true);
  assert.ok(!fresh.staleTrend&&!fresh.offline);assert.equal(requests,2);
  assert.equal((await svc.widgetData(w,'ecb',true,true)).staleTrend,false);assert.equal(requests,3);
  assert.deepEqual(plain(fresh.records),plain(cached.records));
  assert.equal(Date.parse(store.get(key).at(-1).date),(t+120)*1000);
 }
});
// 已结束时段：最后有价的 15 分钟柱是 05:30，余下 9 个柱为空，截止分钟为 07:59。
function sessionChart(){
 const last=Date.parse('2026-12-26T05:30:00+08:00')/1000;
 const regular={start:last-86*900,end:last+9*900+840};
 const meta={symbol:'USDCNY=X',dataGranularity:'15m',currentTradingPeriod:{regular}};
 const timestamp=Array.from({length:12},(_,i)=>last+(i-2)*900);
 const close=[6.6693,6.6702,6.671299934387207,...Array(9).fill(null)];
 return {chart:{result:[{meta,timestamp,indicators:{quote:[{close}]}}]}};
}
test('24 时：收盘前连续空柱可确认 07:59 同价缓存，详情与组件均不补点、不覆盖原缓存',async()=>{
 for(const reverse of [false,true]){
  const w=reverse?{...config,base:'CNY',quote:'USD'}:config;
  const args={base:w.base,quote:w.quote,hours:24};
  const body=sessionChart(),r=body.chart.result[0],end=r.meta.currentTradingPeriod.regular.end;
  const key=`intraday.${w.base}.${w.quote}.24`,store=fakeStorage();let requests=0;
  const api=service(store,async url=>{if(!url.includes('yahoo'))return {ok:true,json:async()=>latest};requests++;return {ok:true,json:async()=>body}});
  const clean=await api.widgetData(w,'ecb',true);assert.equal(clean.records.length,3);assert.equal(Date.parse(clean.records.at(-1).date),r.timestamp[2]*1000);
  const saved=plain(clean.records);saved.push({...saved.at(-1),date:new Date((end+32)*1000).toISOString(),rate:reverse?1/6.6713:6.6713});store.set(key,saved);
  const detail=await api.intraday(args);assert.equal(detail.warning,'');assert.equal(detail.offline,false);
  const rendered=await api.widgetData(w,'ecb',true);assert.equal(rendered.staleTrend,false);assert.equal(requests,2);
  assert.equal((await api.widgetData(w,'ecb',true,true)).staleTrend,false);assert.equal(requests,3);
  assert.deepEqual(plain(rendered.records),saved);assert.equal(store.get(key),saved);
 }
});
test('24 时：缺柱、截断、时段不符、非空异常值、异价或非收盘末点不视为在线确认',async()=>{
 for(const mode of ['gap','truncated','noMeta','wrongDay','badPrice','otherPrice','beforeEnd','afterEnd','wrongSymbol']){
  const body=sessionChart(),r=body.chart.result[0],regular=r.meta.currentTradingPeriod.regular;
  const cached=Core.parseYahoo(body).map(p=>({base:'USD',quote:'CNY',date:new Date(p.t).toISOString(),rate:p.v}));
  const offset=mode==='beforeEnd'?-60:mode==='afterEnd'?60:0;
  cached.push({...cached.at(-1),date:new Date((regular.end+offset)*1000).toISOString(),rate:mode==='otherPrice'?6.6714:6.6713});
  if(mode==='gap')r.timestamp[6]+=900;
  if(mode==='truncated'){r.timestamp.pop();r.indicators.quote[0].close.pop();}
  if(mode==='noMeta')delete r.meta;
  if(mode==='wrongDay')regular.start+=86400;
  if(mode==='badPrice')r.indicators.quote[0].close[5]=0;
  if(mode==='wrongSymbol')r.meta.symbol='USDJPY=X';
  const store=fakeStorage({'intraday.USD.CNY.24':cached});
  const api=service(store,async url=>({ok:true,json:async()=>url.includes('yahoo')?body:latest}));
  const detail=await api.intraday({base:'USD',quote:'CNY',hours:24});assert.ok(detail.offline,mode);
  const result=await api.widgetData(config,'ecb',true);assert.ok(result.staleTrend,mode);assert.deepEqual(plain(result.records),plain(cached));
 }
});
test('24 时：同一末价的十进制和 Yahoo 单精度表示等价，正反向都不按显示小数位误判',async()=>{
 const t=Date.parse('2026-12-26T05:30:00+08:00')/1000;
 for(const reverse of [false,true]){
  const w=reverse?{...config,base:'CNY',quote:'USD'}:config;
  let first=true,price=6.671299934387207;
  const svc=service(fakeStorage(),async url=>{
   if(!url.includes('yahoo'))return {ok:true,json:async()=>latest};
   const body=plain(yahoo),row=body.chart.result[0];row.timestamp=[t-3600,t-900,first?t+120:t];
   row.indicators.quote[0].close[2]=first?6.6713:price;
   return {ok:true,json:async()=>body};
  });
  const original=await svc.widgetData(w,'ecb',true);first=false;
  const detail=await svc.intraday({base:w.base,quote:w.quote,hours:24});assert.equal(detail.offline,false);
  const matched=await svc.widgetData(w,'ecb',true);assert.equal(matched.staleTrend,false);
  assert.deepEqual(matched.records,original.records);
  price=Math.fround(6.671301); // 即使显示四位小数仍相同，实际行情已不同。
  assert.ok((await svc.widgetData(w,'ecb',true,true)).staleTrend);
 }
});
test('24 时与 7 天并发：同日相同报价不会因先后写入误报灰点，不同报价仍保护先完成的结果',async()=>{
 for(const different of [false,true]){
  const store=fakeStorage();let release;const gate=new Promise(r=>release=r);
  const make=held=>service(store,async url=>{
   if(url.includes('yahoo'))return {ok:true,json:async()=>yahoo};
   if(held)await gate;
   const data=plain(latest);if(held&&different)data.find(r=>r.quote==='CAD').rate+=0.1;
   return {ok:true,json:async()=>held?data.reverse():data};
  });
  const slow=make(true).widgetData(config,'ecb',true);
  const fast=await make(false).widgetData({...config,days:7},'ecb',true);
  let writes=0;const set=store.set;store.set=(key,value)=>{if(key.startsWith('rates.ecb.v2'))writes++;return set(key,value)};
  release();const day=await slow;assert.equal(day.offline,different);assert.equal(day.staleTrend,false);
  assert.equal(writes,0);assert.deepEqual(plain(day.snapshot),plain(fast.snapshot));
 }
});
test('24 时：同段异价、跨段同价、非整刻旧点、仍在形成的采样段和断网均不冒充确认',async()=>{
 const t=Date.parse('2025-12-26T05:30:00+08:00')/1000;
 for(const [grid,oldOffset,newOffset,price] of [[t,120,0,6.81],[t,900,0,6.8],[t,120,60,6.8],[Math.floor(Date.now()/900000)*900+900,120,0,6.8],[t,120,0,null]]){
  let first=true;const svc=service(fakeStorage(),async url=>{
   if(!url.includes('yahoo'))return {ok:true,json:async()=>latest};
   if(!first&&price===null)throw Error('offline');
   const body=plain(yahoo),row=body.chart.result[0];row.timestamp=[grid-3600,grid-900,grid+(first?oldOffset:newOffset)];
   if(!first)row.indicators.quote[0].close[2]=price;
   return {ok:true,json:async()=>body};
  });
  const cached=await svc.widgetData(config,'ecb',true);first=false;
  const detail=await svc.intraday({base:'USD',quote:'CNY',hours:24});
  assert.ok(detail.offline&&detail.warning);const w=await svc.widgetData(config,'ecb',true);
  assert.ok(w.staleTrend);assert.deepEqual(plain(w.records),plain(cached.records));
 }
});
test('24 时旧响应会先核对备用站；两站都落后则保留较新缓存及灰点',async()=>{
 const store=fakeStorage(),urls=[];let mode='fresh';
 const api=service(store,async url=>{
  if(!url.includes('yahoo'))return {ok:true,json:async()=>latest};
  urls.push(url);const body=plain(yahoo),r=body.chart.result[0];
  if(mode==='bothOld'||(mode==='firstOld'&&url.includes('query1.')))r.timestamp=r.timestamp.map(t=>t-900);
  return {ok:true,json:async()=>body};
 });
 const fresh=await api.widgetData(config,'ecb',true);assert.equal(urls.length,1);
 mode='firstOld';const verified=await api.widgetData(config,'ecb',true);
 assert.equal(urls.length,3);assert.equal(verified.staleTrend,false);assert.deepEqual(verified.records,fresh.records);
 mode='bothOld';const fallback=await api.widgetData(config,'ecb',true);
 assert.equal(urls.length,5);assert.ok(fallback.staleTrend);assert.deepEqual(fallback.records,fresh.records);
 assert.equal(api.lastDayIssue(config,'ecb'),'走势报价较旧');
});
test('小组件超时只使用经过新时差规则计算的双币交叉缓存',async()=>{
 const w={...config,base:'JPY'},store=fakeStorage({'rates.ecb.v2':fixture,'intraday.JPY.CNY.24':records.map(r=>({...r,base:'JPY'}))});
 const svc=service(store,async()=>({ok:true,json:async()=>yahoo}));
 assert.equal(svc.cachedWidget(w,'ecb',true).records.length,0);
 const fresh=await svc.intraday({base:w.base,quote:w.quote,hours:24});
 const cached=svc.cachedWidget(w,'ecb',true);assert.ok(cached.staleTrend);assert.equal(cached.records.length,3);assert.deepEqual(plain(cached.records),plain(fresh.value));
});

test('小屏隐藏来源时不显示状态点或缓存文字，保留长周期标签和全宽走势',async()=>{
 for(const [family,width,height] of [['systemSmall',141,141],['systemMedium',292,141],['systemLarge',292,311]]){
  const text=await render(family,records,{showSource:false},365,false,{width,height},true);
  assert.doesNotMatch(text,/缓存|欧洲央行/);if(family!=='systemSmall')assert.match(text,/1年/);
  const svg=nodes(JSON.parse(text),'SVG')[0];assert.equal(svg.props.frame.width,width);
  assert.ok(svg.props.frame.height>25);assert.equal((svg.props.code.match(/stop-color="#ef2c73"/g)||[]).length,2);
 }
});
test('反向货币对正确绑定互换按钮和金额，横盘走势仍全宽且无伪造涨跌',async()=>{
 const flat=records.map(r=>({...r,base:'CNY',quote:'USD',rate:1/7}));
 for(const family of families){
  const text=await render(family,flat,{source:'fawaz-pages',decimals:4},7,false,sizes[family],false,true);
  assert.match(text,/14\.2857/);assert.match(text,/开源汇率 · Cloudflare/);
  if(family!=='systemSmall')assert.match(text,/\+0\.0000%/);
 }
});
test('中大号涨跌按金额小数位显示，设置为零位仍保留方向，持平补足尾零',async()=>{
 for(const family of ['systemMedium','systemLarge']){
  for(const [decimals,expected] of [[0,['+2%','-2%','+0%']],[2,['+1.68%','-1.68%','+0.00%']],[4,['+1.6789%','-1.6789%','+0.0000%']]]){
   for(const [i,rate] of [1.016789,.983211,1].entries()){
    const rows=[{...records[0],rate:1},{...records[1],rate}];
    const view=JSON.parse(await render(family,rows,{defaultAmount:10,decimals}));
    const delta=nodes(view,'Text').find(t=>String(t.children[0]).endsWith('%'));
    assert.equal(delta.children[0],expected[i],`${family} ${decimals} 位：${rate}`);
   }
  }
 }
});
test('涨跌数值上涨为红、下跌为绿、持平为灰，深浅色均生效',async()=>{
 for(const family of ['systemMedium','systemLarge']){
  for(const [rate,light,dark] of [[7.2,'#CE345E','#FF81A2'],[6.9,'#138348','#47D987'],[7,'#656569','#B0B0B3']]){
   const view=JSON.parse(await render(family,[records[0],{...records[1],rate}]));
   const delta=nodes(view,'Text').find(t=>String(t.children[0]).endsWith('%'));
   assert.deepEqual(delta.props.foregroundStyle,{light,dark});
  }
 }
});
test('小号六个周期均按设置请求走势，隐藏来源后空间留给曲线',async()=>{
 for(const {days} of Core.PERIODS){
  const read=async showSource=>nodes(JSON.parse(await render('systemSmall',records,{showSource},days)),'SVG')[0].props.frame.height;
  assert.ok(await read(false)>await read(true));
 }
});

// 兼容编译可能将幂运算降级成只接受 Number 的 Math.pow；不能只验证 WebView 的 ES2020 构建。
test('兼容编译：Cloudflare USD/CNY 手动刷新、组件换算与离线回读均保留十进制精度',async()=>{
 const target=ts.ScriptTarget.ES2015;
 const core=loadTS('core.ts',{},{},target).exports;
 const store=fakeStorage({'settings.v1':{...plain(core.normalizeSettings(null)),source:'fawaz-pages',decimals:4}});
 const fetch=async url=>({ok:true,json:async()=>url.includes('yahoo')?yahoo:{date:fixture.date,eur:fixture.rates}});
 const svc=loadTS('service.ts',{'./core':core,scripting:{fetch}},{Storage:store,setTimeout,clearTimeout},target).exports;
 const prefs=svc.readWidget(),settings=svc.readSettings();
 const data=await svc.widgetData(prefs,settings.source,true,true,15000);
 assert.equal(data.rate,7);assert.equal(data.records.length,3);assert.equal(data.offline,false);
 assert.equal(core.convert(settings.defaultAmount,prefs.base,prefs.quote,data.snapshot).toFixed(settings.decimals),'700.0000');
 assert.equal(svc.cachedWidget(prefs,settings.source,true).rate,7);
 assert.equal(core.calculate('0.57-0.535'),.035);assert.equal(core.calculate('0.3-0.2-0.1'),0);
 assert.equal(core.convert(1,'USD','JPY',{rates:{USD:1e-7,JPY:1e-9}}),.01);
});
test('24 时：App 手刷和详情成功后，桌面跨环境复用刚验证的走势，不重复请求，强制刷新仍联网',async()=>{
 for(const path of ['manual','detail']){
  const store=fakeStorage(),calls=[];
  const app=service(store,async url=>({ok:true,json:async()=>url.includes('yahoo')?yahoo:latest}));
  if(path==='manual')await app.widgetData(config,'ecb',true,true,15000);
  else{await app.latest();await app.intraday({base:'USD',quote:'CNY',hours:24});}
  const desktop=service(store,async url=>{calls.push(url);if(url.includes('yahoo'))throw Error('offline');return {ok:true,json:async()=>latest}});
  const data=await desktop.widgetData(config,'ecb',true);assert.equal(calls.length,0);assert.ok(!data.staleTrend&&!data.offline);
  assert.deepEqual(plain(data.records),plain(store.get('intraday.USD.CNY.24')));
  assert.ok((await desktop.widgetData(config,'ecb',true,true)).staleTrend);
  assert.equal(calls.filter(u=>u.includes('yahoo')).length,2);
  assert.ok((await desktop.widgetData(config,'ecb',true)).staleTrend,'本次手刷新失败不能沿用上一次成功状态');
 }
});
test('24 时：短期结果不续期、不串币对和来源，时钟回拨、底层走势变化或报价失败不能冒充成功',async()=>{
 const store=fakeStorage(),key='intraday.USD.CNY.24';let now=Date.now();
 class Clock extends Date{static now(){return now}}
 const make=fetch=>loadTS('service.ts',{'./core':Core,scripting:{fetch}},{Storage:store,Date:Clock,setTimeout,clearTimeout}).exports;
 const app=make(async url=>({ok:true,json:async()=>url.includes('yahoo')?yahoo:latest}));
 const bad=make(async url=>{throw Error('offline')});
 const seed=async()=>{await app.widgetData(config,'ecb',true,true,15000)};
 await seed();now+=19000;assert.equal((await bad.widgetData(config,'ecb',true)).staleTrend,false);
 now+=1001;const expired=await bad.widgetData(config,'ecb',true);assert.ok(expired.staleTrend&&expired.offline);
 await seed();now--;assert.ok((await bad.widgetData(config,'ecb',true)).staleTrend);now++;
 await seed();const changed=plain(store.get(key));changed[1].rate+=.1;store.set(key,changed);assert.ok((await bad.widgetData(config,'ecb',true)).staleTrend);
 await seed();assert.equal((await bad.widgetData({...config,days:7},'ecb',true)).records.length,0);
 assert.equal((await bad.widgetData({...config,quote:'JPY'},'ecb',true)).records.length,0);
 store.set(Core.SOURCE_MAP.get('boc').cache,fixture);assert.ok((await bad.widgetData(config,'boc',true)).staleTrend);
 await seed();store.remove('rates.ecb.v2.fetchedAt');assert.ok((await bad.widgetData(config,'ecb',true)).offline);
});
test('24 时：收盘同价允许 Yahoo 明确标为 USD/CNY 的 CNY=X，拒绝方向不符或不明确的别名',async()=>{
 for(const name of ['USD/CNY','CNY/USD',undefined]){
  const body=sessionChart(),r=body.chart.result[0];Object.assign(r.meta,{symbol:'CNY=X',shortName:name,currency:'CNY',instrumentType:'CURRENCY'});
  const cached=Core.parseYahoo(body).map(p=>({base:'USD',quote:'CNY',date:new Date(p.t).toISOString(),rate:p.v}));
  cached.push({...cached.at(-1),date:new Date(r.meta.currentTradingPeriod.regular.end*1000).toISOString()});
  const store=fakeStorage({'intraday.USD.CNY.24':cached});
  const svc=service(store,async url=>({ok:true,json:async()=>url.includes('yahoo')?body:latest}));
  const d=await svc.widgetData(config,'ecb',true);assert.equal(d.staleTrend,name!=='USD/CNY');
 }
});
test('24 时：App 刷新成功后，桌面在途请求的迟到失败不能覆盖刚验证的结果',async()=>{
 const store=fakeStorage();let release;const gate=new Promise(r=>release=r);
 const desktop=service(store,async url=>{if(url.includes('yahoo')){await gate;throw Error('offline')}return {ok:true,json:async()=>latest}});
 const pending=desktop.widgetData(config,'ecb',true);
 const app=service(store,async url=>({ok:true,json:async()=>url.includes('yahoo')?yahoo:latest}));
 const fresh=await app.widgetData(config,'ecb',true,true);release();const result=await pending;
 assert.ok(!result.staleTrend&&!result.offline);assert.deepEqual(plain(result.records),plain(fresh.records));assert.equal(result.retryMinutes,undefined);
});
test('24 时：按来源和方向记录桌面异常，首次 5 分钟重试，同批次不顺延，恢复清除，其他周期不变',async()=>{
 const store=fakeStorage();let now=Date.now(),fault='trend';class Clock extends Date{static now(){return now}}
 const svc=loadTS('service.ts',{'./core':Core,scripting:{fetch:async url=>{
  const chart=url.includes('yahoo');if(fault===(chart?'trend':'quote'))throw Error('offline');
  return {ok:true,json:async()=>chart?yahoo:latest};
 }}},{Storage:store,Date:Clock,setTimeout,clearTimeout}).exports;
 const display=()=>svc.widgetData(config,'ecb',true);
 const first=await display();assert.equal(first.retryMinutes,5);assert.equal(svc.lastDayIssue(config,'ecb'),'走势请求失败');
 assert.equal(svc.lastDayIssue({...config,days:7},'ecb'),undefined);assert.equal(svc.lastDayIssue({...config,quote:'JPY'},'ecb'),undefined);assert.equal(svc.lastDayIssue(config,'boc'),undefined);
 now+=60000;assert.equal((await display()).retryMinutes,4);now+=240000;assert.equal((await display()).retryMinutes,undefined);
 assert.equal((await svc.widgetData({...config,days:7},'ecb',true)).retryMinutes,undefined);
 fault='';assert.equal((await display()).retryMinutes,undefined);assert.equal(svc.lastDayIssue(config,'ecb'),undefined);
 now+=3600000;fault='quote';assert.equal((await display()).offline,true);assert.equal(svc.lastDayIssue(config,'ecb'),'汇率源异常');
});
test('24 时：真实桌面渲染在走势失败时保留灰点并只调整自己的时间线，成功后恢复原间隔',async()=>{
 const store=fakeStorage();let failed=false,globalCalls=0;
 const svc=service(store,async url=>{if(failed&&url.includes('yahoo'))throw Error('offline');return {ok:true,json:async()=>url.includes('yahoo')?yahoo:latest}});
 svc.saveWidget({...config,minutes:120});
 for(const fail of [false,true,false]){
  failed=fail;let done;const output=new Promise(r=>done=r);
  const host=Object.fromEntries(['Button','HStack','VStack','Text','SVG','Spacer','Image','RoundedRectangle'].map(x=>[x,x]));
  host.Widget={family:'systemMedium',displaySize:sizes.systemMedium,reloadAll(){globalCalls++},present:(view,options)=>done({view,options})};
  const React={createElement(type,props,...children){return typeof type==='function'?type({...props,children}):{type,props,children}}};
  loadTS('widget.tsx',{scripting:host,'./app_intents':{SwapExchangePair:s=>s,SetExchangePeriod:s=>s},'./core':Core,'./service':svc},{React});
  const {view,options}=await output,caption=view.children[0].children[1].children.at(-1);
  assert.deepEqual(plain(caption.children[0].props.fill),fail?{light:'#656569',dark:'#B0B0B3'}:'#ef2c73');
  assert.equal(options.reloadPolicy.policy,'after');assert.ok(Math.abs(+options.reloadPolicy.date-Date.now()-(fail?5:120)*60000)<1500);
  assert.equal(globalCalls,0);assert.equal(svc.readWidget().minutes,120);
 }
});

test('从 1.5.78 升级忽略独立货币值，不改变换算偏好、货币对、周期和刷新间隔',async()=>{
 const saved={base:'JPY',quote:'EUR',days:7,minutes:180};
 const settings={...plain(Core.normalizeSettings(null)),defaultAmount:1000};
 const store=fakeStorage({'widget.config.v1':{...saved,amount:10},'settings.v1':settings});
 const svc=service(store,async()=>{});
 assert.deepEqual(plain(svc.readWidget()),saved);assert.deepEqual(plain(svc.readSettings()),settings);
 svc.saveWidget({...svc.readWidget(),days:30});
 assert.deepEqual(plain(store.get('widget.config.v1')),{...saved,days:30});assert.deepEqual(store.get('settings.v1'),settings);
});
