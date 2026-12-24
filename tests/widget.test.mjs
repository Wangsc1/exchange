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
  assert.doesNotMatch(JSON.stringify(face),/1 (USD|CNY) =|汇率详情|美元|人民币|¥|\$/);
  const chart=small?plot:plot.children[0];
  assert.equal(chart.props.frame.width,displaySize.width);assert.ok(chart.props.frame.height>=18);
  if(rows.length>1){
   assert.equal(chart.type,'SVG');const svg=chart.props.code;
   assert.match(svg,/d="M0\.00,/);assert.ok(svg.includes(`${displaySize.width}.00,`));
   assert.match(svg,/stroke="#ef2c73"/);assert.doesNotMatch(svg,/<circle|NaN|Infinity/);
   assert.equal(svg.includes('stroke-dasharray'),large);
   if(large)assert.equal(nodes(plot,'Text').length,5);
  }else assert.equal(chart.children[0],'暂无走势');
  const dots=nodes(small?footer:money,'RoundedRectangle');
  assert.equal(dots.length,settings.showSource!==false||offline||(small&&staleTrend)?1:0);
  if(dots.length){assert.equal(dots[0].props.fill,'#ef2c73');assert.equal(dots[0].props.frame.width,5);}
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
  const text=await render(f,records);assert.match(text,/stroke-linejoin/);assert.ok(text.includes('#ef2c73'));assert.doesNotMatch(nodes(JSON.parse(text),'SVG')[0].props.code,/#d1d1d6/i);assert.match(text,/linearGradient/);assert.doesNotMatch(text,/<circle/);assert.match(text,/ Q\d/);if(f!=='systemSmall')assert.match(text,/\+1\.4286%/);assert.match(text,/USD\/CNY/);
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
 assert.ok(one.includes('欧洲央行'));assert.doesNotMatch(await render('systemSmall',records),/人民币|¥/);assert.doesNotMatch(one,/0\.0000%/);
});

test('中大号走势仅显示周期，报价来源仍可见',async()=>{
 for(const family of ['systemMedium','systemLarge'])for(const {days,label} of Core.PERIODS){
  const text=await render(family,records,{},days);
  assert.ok(text.includes(JSON.stringify(days===1?'24小时':label)));
  for(const [d,title] of [[1,'24小时'],[7,'7天'],[30,'1月']]){
   assert.ok(text.includes(JSON.stringify(title)));assert.equal(text.split(JSON.stringify('period:'+d)).length,2);
  }
  assert.equal(text.split('#C51D5B').length,[1,7,30].includes(days)?2:1);assert.doesNotMatch(text,/· Yahoo|· ECB/);assert.match(text,/欧洲央行/);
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

test('三尺寸玫红来源点遵循来源开关，报价和走势缓存分别标记',async()=>{
 for(const family of ['systemSmall','systemMedium','systemLarge']){
  const text=await render(family,records);
  assert.ok(text.includes('"欧洲央行"'));assert.doesNotMatch(text,/数据 |1月2日/);
  if(family==='systemLarge'){assert.match(text,/1\/01/);assert.match(text,/1\/04/);}
  assert.ok((await render(family,records,{},1,true)).includes('"缓存 · 欧洲央行"'));
  assert.ok((await render(family,records,{showSource:false},1,true)).includes('"缓存"'));
 }
});
test('小组件超时只使用经过新时差规则计算的双币交叉缓存',async()=>{
 const w={...config,base:'JPY'},store=fakeStorage({'rates.ecb.v2':fixture,'intraday.JPY.CNY.24':records.map(r=>({...r,base:'JPY'}))});
 const svc=service(store,async()=>({ok:true,json:async()=>yahoo}));
 assert.equal(svc.cachedWidget(w,'ecb',true).records.length,0);
 const fresh=await svc.intraday({base:w.base,quote:w.quote,hours:24});
 const cached=svc.cachedWidget(w,'ecb',true);assert.ok(cached.staleTrend);assert.equal(cached.records.length,3);assert.deepEqual(plain(cached.records),plain(fresh.value));
});

test('小屏长周期及缓存提示不挤占曲线宽度，隐藏来源仍标记走势缓存',async()=>{
 for(const [family,width,height] of [['systemSmall',141,141],['systemMedium',292,141],['systemLarge',292,311]]){
  const text=await render(family,records,{showSource:false},365,false,{width,height},true);
  assert.match(text,family==='systemSmall'?/走势缓存/:/缓存 · 1年/);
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
