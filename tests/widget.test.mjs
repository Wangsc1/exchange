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
function checkChipColor(chip,swap){
 const button=swap.children[0].children[0],fill=button.props.background.props.fill;
 const pairInk={light:'#000000',dark:'#96BCFF'};
 assert.deepEqual(plain(chip.children[0].props.foregroundStyle),pairInk);
 assert.deepEqual(plain(button.children[0].props.foregroundStyle),pairInk);
 assert.deepEqual(plain(fill),{light:'#F5F5F7',dark:'#303032'});
 assert.deepEqual(plain(chip.props.background.props.fill),{light:'#F2F2F4',dark:fill.dark});
}
async function render(family,rows,settings={},days=1,offline=false,displaySize={width:330,height:164}){
 const host=Object.fromEntries(['Button','HStack','VStack','Text','SVG','Spacer','Image','RoundedRectangle'].map(x=>[x,x]));
 let done;const output=new Promise(r=>done=r);
 host.Widget={family,displaySize,present:(view,options)=>done({view,options})};
 const React={createElement(type,props,...children){return typeof type==='function'?type({...props,children}):{type,props,children}}};
 const svc={readSettings:()=>({...Core.normalizeSettings(null),...settings}),readWidget:()=>({...config,days}),widgetData:async(w,source,trend)=>{
  if(!rows)throw Error('offline');return {snapshot:fixture,config:w,source,offline,rate:7,date:fixture.date,records:trend?rows:[]};
 }};
 loadTS('widget.tsx',{scripting:host,'./app_intents':{SwapExchangePair:s=>s,SetExchangePeriod:s=>'period:'+s},'./core':Core,'./service':svc},{React});
 const {view,options}=await output;assert.equal(options.reloadPolicy.policy,'after');
 const bg=plain(view.props.widgetBackground);
 assert.equal(bg.light,'#FFFFFF');
 assert.deepEqual(bg.dark,{
  gradient:[{color:'#313131',location:0},{color:'#0C0C0C',location:1}],
  startPoint:{x:0,y:0},endPoint:{x:1,y:1}
 });
 assert.equal(view.props.padding,undefined);
 assert.equal(view.props.frame.maxWidth,'infinity');assert.equal(view.props.frame.maxHeight,'infinity');
 const content=view.children[0];
 assert.deepEqual(plain(content.props.padding),{horizontal:family==='systemLarge'?18:14,vertical:11});
 if(rows&&family==='systemSmall'){
  const face=content.children[0],stack=face.children[0];
  assert.equal(face.children[1].type,'Text');assert.equal(stack.props.frame.maxHeight,'infinity');
  assert.deepEqual(Array.from(stack.children,c=>c.type),['HStack','Spacer','HStack','Spacer','HStack','Spacer']);
  const parts=stack.children.filter(c=>c.type==='HStack'),principal=parts[0].children[1];
  const upper=parts[0].children[0],lower=parts[2].children[0],result=parts[2].children[1];
  assert.equal(parts[2].type,'HStack');assert.deepEqual(plain(result.props),plain(principal.props));
  assert.equal(lower.props.background.type,'RoundedRectangle');checkChipColor(upper,parts[1]);checkChipColor(lower,parts[1]);assert.deepEqual(plain(lower.props),plain(upper.props));
  assert.equal(lower.children[0].children[0],'CNY');assert.match(result.children[0],/^[0-9,.]+$/);
  assert.deepEqual(plain(principal.props.foregroundStyle),{light:'#1C1C1E',dark:'#FFFFFF'});assert.equal(principal.props.fontWeight,'bold');assert.equal(principal.props.font,20);
  assert.equal(parts[1].props.frame.width,upper.props.frame.width);
  assert.equal(parts[1].children[0].type,'Button');assert.equal(parts[1].children[0].props.intent,'USD/CNY');
 }
 if(rows&&family!=='systemSmall'){
  const face=content.children[0],left=family==='systemLarge'?face.children[0]:face.children[0].children[1];
  if(family==='systemLarge')assert.doesNotMatch(JSON.stringify(face),/汇率详情/);
  if(family==='systemMedium'){
   assert.equal(face.type,'HStack');assert.doesNotMatch(JSON.stringify(left),/最高|最低|平均|涨跌/);
   assert.equal(face.children[1].type,'RoundedRectangle');const right=face.children[2];assert.equal(right.type,'VStack');
   assert.equal(face.children[0].props.alignment,'leading');assert.equal(right.props.spacing,displaySize.height<158||days>30?4:7);
   assert.doesNotMatch(JSON.stringify(right),/欧洲央行/);
   if(settings.showSource!==false)assert.match(JSON.stringify(face.children[0].children.at(-1)),/欧洲央行/);
   if(rows.length>1)assert.equal(right.children[2].type,'SVG');
   const grid=right.children[3];assert.equal(grid.type,'VStack');
   assert.deepEqual(Array.from(grid.children,row=>Array.from(row.children,c=>c.children[0].children[0])),[['最高','最低'],['平均','涨跌']]);
  }
  assert.equal(JSON.stringify(content).split('USD/CNY').length,2);
  assert.equal(left.props.alignment,'leading');assert.equal(left.children[1].children[0].type,'Button');
  assert.equal(left.children[0].props.frame.height,left.children[2].props.frame.height);
  for(const [index,code] of [[0,'USD'],[2,'CNY']]){
   const row=left.children[index];assert.equal(row.type,'HStack');
   assert.equal(row.children[0].children[0].children[0],code);
   checkChipColor(row.children[0],left.children[1]);
   assert.equal(row.children[0].props.frame.width,left.children[1].props.frame.width);
   const large=family==='systemLarge';
   assert.equal(row.children[large?1:2].type,'Spacer');
   const amount=row.children[large?2:1];
   assert.deepEqual(plain(amount.props.foregroundStyle),{light:'#1C1C1E',dark:'#FFFFFF'});assert.equal(amount.type,'Text');assert.match(amount.children[0],/^[0-9,.]+$/);
  }
  assert.doesNotMatch(JSON.stringify(left),/美元|人民币|¥|\$/);
 }
 assert.ok(Math.abs(+options.reloadPolicy.date-Date.now()-3600000)<1000);return JSON.stringify(view);
}
test('主屏三尺寸真实 JSX：深浅色共用无端点标记的玫红曲线、涨跌、详情统计、缺数据提示',async()=>{
 const small=await render('systemSmall',records);assert.match(small,/700\.00/);assert.doesNotMatch(small,/svg|period:/);
 for(const f of ['systemMedium','systemLarge']){
  const text=await render(f,records);assert.match(text,/stroke-linejoin/);assert.ok(text.includes('#ef2c73'));assert.doesNotMatch(text,/#d1d1d6/i);assert.match(text,/linearGradient/);assert.doesNotMatch(text,/<circle/);assert.match(text,/ Q\d/);assert.match(text,/\+1\.4286%/);assert.match(text,/USD\/CNY/);
  assert.ok(!text.includes('5,000 USD'));assert.ok(text.includes('涨跌'));assert.doesNotMatch(text,/NaN|Infinity/);
  const empty=await render(f,[]);assert.match(empty,/暂无走势/);assert.doesNotMatch(empty,/svg|0\.00%/);
  assert.match(await render(f,null),/暂无可用汇率/);
 }
});

test('三尺寸按设置换算，统计与详情同口径，单位汇率和涨跌不随金额缩放',async()=>{
 for(const family of ['systemSmall','systemMedium','systemLarge']){
  const text=await render(family,records,{defaultAmount:1000,decimals:4,symbols:false,showSource:false});
  for(const s of ['1,000','7,000.0000','1 USD = 7 CNY'])assert.ok(text.includes(s),s);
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

test('三尺寸左下角仅显示来源和缓存状态，大号仍有曲线起止日期',async()=>{
 for(const family of ['systemSmall','systemMedium','systemLarge']){
  const text=await render(family,records);
  assert.ok(text.includes('"欧洲央行"'));assert.doesNotMatch(text,/数据 |1月2日/);
  if(family==='systemLarge'){assert.match(text,/1月1日/);assert.match(text,/1月4日/);}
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

test('小屏长周期为实际周期预留空间，两个主题共用同一张玫红走势图',async()=>{
 const view=JSON.parse(await render('systemMedium',records,{},365,false,{width:292,height:141}));
 const right=view.children[0].children[0].children[2];
 assert.equal(right.children[1].children[0],'1年');
 const {frame,code}=right.children[2].props;
 assert.equal(frame.width,132);assert.ok(frame.height>=16&&frame.height<=22);
 assert.equal(typeof code,'string');
 assert.doesNotMatch(code,/<circle/);
 assert.match(code,/stroke="#ef2c73"/);
 assert.equal((code.match(/stop-color="#ef2c73"/g)||[]).length,2);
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
