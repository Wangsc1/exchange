// 真实网页源码的DOM与消息桥模拟，不是iPhone真机验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {root,Core,fixture,plain} from './helpers.mjs';
const {Window}=await import(pathToFileURL(process.env.HAPPY_DOM_PATH||createRequire(import.meta.url).resolve('happy-dom')).href);
const tick=()=>new Promise(r=>setTimeout(r,25));
async function boot(options={}){
 const saves=[],requests=[],replies=[];let closed=false;
 const w=new Window({settings:{enableJavaScriptEvaluation:true,device:{prefersColorScheme:options.theme||'light'}}});w.confirm=()=>true;
 const handle=async(action,value)=>{
  requests.push({action,value:plain(value??null)});
  if(action==='widgetConfig')return options.widget||Core.widgetConfig();
  if(action==='widgetSave'){options.widget=plain(value);return {saved:options.widget};}
  if(action==='widgetPreview')return true;
  if(action==='widgetRefresh')return '已请求重载';
  if(action==='config')return options.config||Core.normalizeConfig(null);
  if(action==='settings')return options.settings||Core.normalizeSettings(null);
  if(action==='save'||action==='saveSettings'){saves.push(plain(value));return plain(value);}
  if(action==='latest'){
   if(options.delayLatest&&value===options.delayLatest)return options.delay;
   if(options.error||options.errorSources?.includes(value))throw new Error('离线且没有缓存');
   return {value:options.snapshots?.[value]||options.snapshot||fixture,fetchedAt:Date.now(),offline:!!options.offline,warning:options.offline?'离线缓存':''};
  }
  if(action==='intraday')return {value:options.intraday?options.intraday(value):[{date:'2026-01-02T00:00:00.000Z',base:value.base,quote:value.quote,rate:2},{date:'2026-01-02T12:00:00.000Z',base:value.base,quote:value.quote,rate:3}],offline:false,warning:''};
  if(action==='history')return {value:[{date:'2026-01-02',base:value.base,quote:value.quote,rate:Core.convert(1,value.base,value.quote,fixture)}],offline:false,warning:''};
  throw new Error(action);
 };
 w.webkit={messageHandlers:{exchange:{postMessage:m=>{handle(m.action,m.value).then(value=>({ok:true,value}),e=>({ok:false,error:e.message})).then(r=>{if(!closed){replies.push({action:m.action});w.__exchangeReply({id:m.id,...r});}});}}}};
 w.document.write(readFileSync(root+'web/index.html','utf8'));
 w.eval(readFileSync(root+'web/core.js','utf8')+'\n'+readFileSync(root+'web/ui.js','utf8'));
 await tick();
 return {window:w,document:w.document,saves,requests,replies,get page(){return w.document.querySelector('.page:not(.hidden)').id},async click(id){w.document.getElementById(id).click();await tick();},async pop(){for(const [type,x] of [['touchstart',10],['touchend',150]]){const e=new w.Event(type);e.touches=type==='touchstart'?[{clientX:x,clientY:200}]:[];e.changedTouches=[{clientX:x,clientY:200}];w.document.dispatchEvent(e);}await tick();},async close(){closed=true;await w.happyDOM.abort();}};
}
function key(a,k){[...a.document.querySelectorAll('#keyboard button')].find(b=>b.textContent===k).click();}
function choose(a,query){const input=a.document.getElementById('search');input.value=query;input.dispatchEvent(new a.window.Event('input'));a.document.querySelector('.currency').click();}

test('主页六行、键盘计算与点击默认基准，存储跨网页栈保留',async()=>{const a=await boot();try{assert.equal(a.page,'home');assert.equal(a.document.querySelectorAll('.row').length,6);assert.equal(a.document.getElementById('refresh'),null);assert.equal(a.requests.filter(r=>r.action==='latest').length,1);key(a,'2');key(a,'+');key(a,'3');key(a,'×');key(a,'4');await a.click('equals');assert.equal(a.saves.at(-1).amount,14);a.document.querySelector('.rowContent').click();await tick();assert.equal(a.saves.at(-1).amount,100);assert.equal(a.saves.at(-1).base,'USD');await a.click('settings');await a.pop();assert.equal(a.document.querySelector('.row.active .code').textContent,'USD');assert.equal(a.document.querySelector('.row.active .amount').textContent,'100');key(a,'1');key(a,'÷');key(a,'0');await a.click('equals');assert.match(a.document.getElementById('toast').textContent,/除以零/);}finally{await a.close();}});
test('灰色开关、aria及设置值跨页面同步，版本只在设置',async()=>{const a=await boot();try{assert.equal(a.document.querySelector('#home #version'),null);await a.click('settings');assert.equal(a.page,'menu');assert.equal(a.document.getElementById('version').textContent,'汇率 版本 '+Core.VERSION);assert.match(a.document.getElementById('lastUpdated').textContent,/今天\d{2}:\d{2}/);for(const id of ['symbols','showSource']){const b=a.document.getElementById(id);assert.equal(b.getAttribute('role'),'switch');assert.equal(b.getAttribute('aria-checked'),'true');assert.ok(b.querySelector('.toggle.on .toggleDot'));assert.equal(b.querySelector('.toggle').getAttribute('aria-hidden'),'true');await a.click(id);assert.equal(a.document.getElementById(id).getAttribute('aria-checked'),'false');assert.ok(a.document.getElementById(id).querySelector('.toggle:not(.on) .toggleDot'));}await a.pop();assert.equal(a.document.querySelector('.name').textContent,'美元');assert.equal(a.document.getElementById('source').classList.contains('hidden'),true);}finally{await a.close();}});
test('三级小数页、示例、保存pop、无卡片样式与即时格式',async()=>{const a=await boot();try{await a.click('settings');await a.click('setting-decimals');assert.equal(a.page,'decimalSettings');assert.equal(a.document.querySelector('#decimalSettings h1').textContent,'小数点设置');assert.equal(a.document.getElementById('fiatDecimalsValue').textContent,'2 位');await a.click('fiatDecimals');assert.equal(a.page,'decimalChoices');const bs=[...a.document.querySelectorAll('#decimalChoiceRows button')];assert.deepEqual(bs.map(b=>b.querySelector('.decimalLabel').textContent),['无','2 位','4 位']);assert.deepEqual(bs.map(b=>b.querySelector('.decimalExample').textContent),['1,234','1,234.00','1,234.0000']);assert.equal(bs[1].getAttribute('aria-checked'),'true');bs[2].click();await tick();assert.equal(a.page,'decimalSettings');assert.equal(a.saves.at(-1).decimals,4);assert.equal(a.document.getElementById('fiatDecimalsValue').textContent,'4 位');await a.pop();assert.match(a.document.getElementById('setting-decimals').textContent,/4 位/);await a.pop();assert.match(a.document.querySelector('.row:not(.active) .amount').textContent,/\.\d{4}$/);assert.equal(a.page,'home');}finally{await a.close();}});
test('旧版非列表位数保持，选择无后持久化及重载',async()=>{for(const decimals of [1,3,5,6,7,8]){const a=await boot({settings:{...plain(Core.normalizeSettings(null)),decimals}});try{assert.equal(a.saves.length,0);assert.match(a.document.querySelector('.row:not(.active) .amount').textContent,new RegExp('\\.\\d{'+decimals+'}$'));await a.click('settings');await a.click('setting-decimals');assert.equal(a.document.getElementById('fiatDecimalsValue').textContent,decimals+' 位');await a.click('fiatDecimals');assert.equal(a.document.querySelectorAll('#decimalChoiceRows [aria-checked="true"]').length,0);a.document.querySelector('[data-value="0"]').click();await tick();const saved=a.saves.at(-1);assert.equal(saved.decimals,0);await a.pop();await a.pop();assert.doesNotMatch(a.document.querySelector('.row:not(.active) .amount').textContent,/\./);const again=await boot({settings:saved});try{assert.doesNotMatch(again.document.querySelector('.row:not(.active) .amount').textContent,/\./);}finally{await again.close();}}finally{await a.close();}}});
test('默认金额影响主页与详情，恢复列表保留确认',async()=>{const a=await boot({config:{codes:['JPY','CNY','CAD','EUR','GBP','AUD'],base:'CNY',amount:100}});try{await a.click('settings');await a.click('setting-defaultAmount');assert.equal(a.document.querySelector('#sourceCredits').hidden,true);a.document.querySelectorAll('#choiceRows button')[3].click();await tick();assert.equal(a.page,'menu');a.window.confirm=()=>false;await a.click('resetCurrencies');assert.equal(a.document.querySelector('.row .code').textContent,'JPY');a.window.confirm=()=>true;await a.click('resetCurrencies');assert.deepEqual(a.saves.at(-1).codes,plain(Core.DEFAULT_CODES));assert.equal(a.saves.at(-1).base,'CNY');assert.equal(a.saves.at(-1).amount,1000);await a.pop();a.document.querySelector('.rowContent').click();await tick();assert.equal(a.saves.at(-1).amount,1000);a.document.querySelector('.swipe.right').click();await tick();assert.equal(a.page,'detail');assert.match(a.document.getElementById('pair').textContent,/1,?000 USD/);assert.equal(a.requests.filter(r=>r.action==='intraday').at(-1).value.hours,24);a.document.querySelectorAll('#periods button')[1].click();await tick();assert.equal(a.requests.filter(r=>r.action==='intraday').at(-1).value.hours,168);a.document.querySelectorAll('#periods button')[2].click();await tick();assert.ok(a.requests.some(r=>r.action==='history'));assert.equal(a.document.getElementById('detailSource'),null);}finally{await a.close();}});
test('币种选择与详情选择跨网页pop保留，搜索重复和索引',async()=>{const a=await boot();try{a.document.querySelector('.swipe.left').click();await tick();assert.equal(a.page,'selector');assert.ok(a.document.querySelectorAll('#letterIndex .letter').length);choose(a,'日本');await tick();assert.equal(a.page,'home');assert.equal(a.document.querySelector('.code').textContent,'JPY');assert.equal(a.saves.at(-1).codes[0],'JPY');a.document.querySelector('.swipe.left').click();await tick();const input=a.document.getElementById('search');input.value='人民币';input.dispatchEvent(new a.window.Event('input'));assert.equal(a.document.querySelector('.currency').disabled,true);await a.pop();a.document.querySelector('.swipe.right').click();await tick();a.document.querySelectorAll('#pair button')[1].click();await tick();assert.equal(a.page,'selector');choose(a,'欧元');await tick();assert.equal(a.page,'detail');assert.match(a.document.getElementById('pair').textContent,/EUR/);assert.equal(a.requests.filter(r=>r.action==='intraday').at(-1).value.quote,'EUR');}finally{await a.close();}});
test('左右滑过半进入页面，未过半行回弹',async()=>{const a=await boot();try{for(const [dx,target] of [[190,'selector'],[-190,'detail']]){const row=a.document.querySelector('.row'),c=row.querySelector('.rowContent');Object.defineProperty(row,'clientWidth',{value:360});c.setPointerCapture=()=>{};const pointer=(type,x)=>c.dispatchEvent(new a.window.PointerEvent(type,{clientX:x,clientY:30,pointerId:1,bubbles:true}));pointer('pointerdown',200);pointer('pointermove',200+dx/2);assert.equal(c.style.transform,`translateX(${dx/2}px)`);pointer('pointerup',200+dx/2);assert.equal(c.style.transform,'');assert.equal(a.page,'home');pointer('pointerdown',200);pointer('pointermove',200+dx);pointer('pointerup',200+dx);await tick();assert.equal(a.page,target);assert.equal(a.document.querySelector('.page:not(.hidden)').style.transform,'');await a.pop();assert.equal(a.page,'home');}}finally{await a.close();}});
test('源切换pop后立即重取，源署名与显示保持',async()=>{const a=await boot();try{await a.click('settings');assert.equal(a.document.querySelector('#menu .sourceCredits'),null);assert.ok(a.document.querySelector('#menu #version'));await a.click('setting-source');assert.equal(a.document.querySelector('#choices #sourceCredits').hidden,false);a.document.querySelectorAll('#choiceRows button')[Core.SOURCES.findIndex(s=>s.key==='er')].click();await tick();assert.equal(a.page,'menu');assert.equal(a.requests.filter(r=>r.action==='latest').at(-1).value,'er');await a.pop();assert.match(a.document.getElementById('source').textContent,/ExchangeRate-API.*2026-01-02/);assert.equal(a.saves.at(-1).source,'er');}finally{await a.close();}});
test('离线标志与无缓存无假金额',async()=>{const a=await boot({offline:true});try{assert.match(a.document.getElementById('source').textContent,/离线缓存/);}finally{await a.close();}const b=await boot({error:true});try{assert.equal(b.document.querySelector('.amount').textContent,'—');assert.match(b.document.getElementById('toast').textContent,/没有缓存/);}finally{await b.close();}});

test('未完成键盘表达式及fresh状态跨网页页面保持',async()=>{const a=await boot();try{key(a,'2');key(a,'+');await a.click('settings');await a.pop();assert.equal(a.document.getElementById('expression').textContent,'2+ CNY');key(a,'3');await a.click('equals');assert.equal(a.saves.at(-1).amount,5);await a.click('settings');await a.pop();key(a,'8');await a.click('equals');assert.equal(a.saves.at(-1).amount,8);key(a,'⌫');await a.click('equals');assert.equal(a.saves.at(-1).amount,100);await a.click('clear');assert.equal(a.document.getElementById('expression').textContent,'100 CNY');}finally{await a.close();}});
test('旧源延迟响应不覆盖新源、只忽略过期请求',async()=>{let finish;const delay=new Promise(r=>finish=r);const a=await boot({delayLatest:'er',delay});try{await a.click('settings');await a.click('setting-source');a.document.querySelectorAll('#choiceRows button')[Core.SOURCES.findIndex(s=>s.key==='er')].click();await tick();assert.equal(a.page,'menu');await a.pop();await a.click('settings');await a.click('setting-source');a.document.querySelectorAll('#choiceRows button')[Core.SOURCES.findIndex(s=>s.key==='fawaz-pages')].click();await tick();await a.pop();assert.equal(a.page,'home');assert.match(a.document.getElementById('source').textContent,/Cloudflare.*2026-01-02/);finish({value:{...fixture,date:'2025-01-01'},offline:false,warning:'',fetchedAt:1});await tick();assert.equal(a.saves.at(-1).source,'fawaz-pages');assert.doesNotMatch(a.document.getElementById('source').textContent,/2025-01-01/);assert.match(a.document.getElementById('source').textContent,/Cloudflare.*2026-01-02/);}finally{await a.close();}});
test('仅金额编辑配色：默认灰、数字/小数亮色、AC/点击恢复、跨栈与日夜变量',async()=>{const a=await boot();try{const edited=()=>a.document.getElementById('rows').classList.contains('edited');assert.equal(edited(),false);key(a,'+');assert.equal(edited(),false);key(a,'2');assert.equal(edited(),true);await a.click('settings');await a.pop();assert.equal(edited(),true);await a.click('clear');assert.equal(edited(),false);key(a,'.');assert.equal(edited(),true);a.document.querySelector('.rowContent').click();await tick();assert.equal(edited(),false);key(a,'3');assert.equal(edited(),true);await a.click('settings');await a.click('resetCurrencies');await a.pop();assert.equal(edited(),false);const css=readFileSync(root+'web/style.css','utf8');assert.match(css,/#home #rows\.edited \.amount\{color:var\(--fg\)\}/);assert.match(css,/:root\{[^}]*--fg:#1c1c1e;[^}]*--bg:#ffffff;--card:#f5f5f7;/);assert.match(css,/@media\(prefers-color-scheme:dark\)\{\s*:root\{[^}]*--fg:#fff;[^}]*--bg:#000000;--card:#1c1c1e;/);assert.match(css,/\.amount\{[^}]*color:var\(--amount\)/);assert.match(css,/\.active \.amount::after\{[^}]*background:var\(--accent\)/);const rules=css.match(/[^{}]*edited[^{}]*\{[^}]*\}/g);assert.equal(rules.length,1);assert.match(rules[0],/#home #rows\.edited \.amount\{/);assert.doesNotMatch(rules[0],/\.name|\.code|#source|#keyboard|#menu/);assert.equal(a.document.getElementById('source').classList.contains('edited'),false);}finally{await a.close();}});
test('退格删空/AC恢复100或自定义默认值，输入0有效，未完成算式不提前恢复',async()=>{for(const amount of [100,1000]){const a=await boot({settings:{...plain(Core.normalizeSettings(null)),defaultAmount:amount}});try{key(a,'1');key(a,'2');key(a,'+');key(a,'3');key(a,'⌫');assert.equal(a.document.getElementById('expression').textContent,'12+ CNY');assert.equal(a.document.getElementById('rows').classList.contains('edited'),true);key(a,'⌫');assert.equal(a.document.querySelector('.row.active .amount').textContent,'12');key(a,'⌫');assert.equal(a.document.querySelector('.row.active .amount').textContent,'1');key(a,'⌫');await tick();assert.equal(a.saves.at(-1).amount,amount);assert.equal(a.document.querySelector('.row.active .amount').textContent,String(amount));assert.equal(a.document.getElementById('rows').classList.contains('edited'),false);assert.ok(Number(a.document.querySelector('.row:not(.active) .amount').textContent)>0);await a.click('settings');await a.pop();key(a,'0');await tick();assert.equal(a.saves.at(-1).amount,0);assert.equal(a.document.querySelector('.row.active .amount').textContent,'0');assert.equal(a.document.getElementById('rows').classList.contains('edited'),true);await a.click('clear');assert.equal(a.saves.at(-1).amount,amount);assert.equal(a.document.getElementById('rows').classList.contains('edited'),false);key(a,'7');await tick();assert.equal(a.saves.at(-1).amount,7);assert.equal(a.document.querySelector('.row.active .amount').textContent,'7');}finally{await a.close();}}});
test('兼容回退保留网页返回与样式，正式入口使用原生导航且不隐藏按钮',async()=>{const a=await boot();try{const html=readFileSync(root+'web/index.html','utf8');assert.doesNotMatch(html,/返回|id="\w*Back"/);await a.click('settings');assert.equal(a.page,'menu');assert.equal(a.document.getElementById('menu').classList.contains('enterRight'),false);await a.click('setting-decimals');assert.equal(a.page,'decimalSettings');assert.equal(a.document.getElementById('decimalSettings').classList.contains('enterRight'),false);await a.pop();assert.equal(a.page,'menu');await a.pop();assert.equal(a.page,'home');assert.equal(a.document.getElementById('home').classList.contains('enterLeft'),true);a.document.querySelector('.swipe.right').click();await tick();assert.equal(a.page,'detail');assert.equal(a.document.getElementById('detail').classList.contains('enterRight'),true);await a.pop();assert.equal(a.page,'home');assert.equal(a.document.getElementById('home').classList.contains('enterLeft'),true);const entry=readFileSync(root+'index.tsx','utf8');assert.match(entry,/NavigationStack/);assert.doesNotMatch(entry,/navigationBarBackButtonHidden|new Observable/);const css=readFileSync(root+'web/style.css','utf8');assert.match(css,/\.toggle\{[^}]*width:40px;height:24px;[^}]*border:1\.5px solid var\(--toggle\)/);assert.match(css,/\.toggleDot\{[^}]*width:14px;height:14px/);assert.match(css,/\.toggle\.on\{background:var\(--toggle\)/);assert.match(css,/\.decimalCategory,\.decimalOption\{[^}]*min-height:64px;font-size:16px/);assert.match(css,/\.decimalExample\{font-size:14px;color:var\(--muted\)/);assert.match(css,/prefers-color-scheme:dark/);assert.match(css,/font-family:Manrope/);}finally{await a.close();}});
test('全部源的主页只显示一次名称和日期，不显示重复详情',async()=>{for(const s of Core.SOURCES){const a=await boot({settings:{symbols:true,showSource:true,source:s.key,defaultAmount:100,decimals:2}});try{const text=a.document.getElementById('source').textContent;assert.equal(text,s.name+' | 2026-01-02');assert.doesNotMatch(text,/仅供参考/);}finally{await a.close();}}});
test('灰显默认值100/自定义默认连续退格不动，编辑删空后也不可再删默认',async()=>{for(const amount of [100,1000]){const a=await boot({config:{...plain(Core.normalizeConfig(null)),amount},settings:{...plain(Core.normalizeSettings(null)),defaultAmount:amount}});try{const amounts=()=>[...a.document.querySelectorAll('.amount')].map(e=>e.textContent);const initial=amounts(),count=a.saves.length;for(let i=0;i<6;i++)key(a,'⌫');await tick();assert.deepEqual(amounts(),initial);assert.equal(a.saves.length,count);assert.equal(a.document.getElementById('rows').classList.contains('edited'),false);await a.click('clear');assert.deepEqual(amounts(),initial);key(a,'2');key(a,'3');key(a,'⌫');assert.equal(a.document.querySelector('.row.active .amount').textContent,'2');key(a,'⌫');await tick();assert.deepEqual(amounts(),initial);const saves=a.saves.length;for(let i=0;i<6;i++)key(a,'⌫');await tick();assert.deepEqual(amounts(),initial);assert.equal(a.saves.length,saves);key(a,'0');await tick();assert.equal(a.saves.at(-1).amount,0);assert.equal(a.document.getElementById('rows').classList.contains('edited'),true);a.document.querySelector('.rowContent').click();await tick();const afterClick=amounts();for(let i=0;i<6;i++)key(a,'⌫');await tick();assert.deepEqual(amounts(),afterClick);}finally{await a.close();}}});
test('切换到缺已有币的源不改配置金额、不补混源；缺失行无法误设基准/开详情，可替换非基准',async()=>{const cfg={codes:['ILS','CNY','CAD','EUR','GBP','AUD'],base:'CNY',amount:100};const a=await boot({config:cfg,snapshots:{ecb:{...fixture,rates:{...fixture.rates,ILS:4.2}},safe:fixture}});try{assert.notEqual(a.document.querySelector('.amount').textContent,'—');await a.click('settings');await a.click('setting-source');a.document.querySelectorAll('#choiceRows button')[Core.SOURCES.findIndex(s=>s.key==='safe')].click();await tick();await a.pop();assert.equal(a.document.querySelector('.code').textContent,'ILS');assert.equal(a.document.querySelector('.amount').textContent,'—');assert.match(a.document.getElementById('source').textContent,/国家外汇管理局.*不覆盖已选 ILS/);assert.equal(a.document.querySelector('.row.active .amount').textContent,'100');const saves=a.saves.length;a.document.querySelector('.rowContent').click();await tick();assert.equal(a.saves.length,saves);assert.equal(a.document.querySelector('.row.active .code').textContent,'CNY');a.document.querySelector('.swipe.right').click();await tick();assert.equal(a.page,'home');assert.match(a.document.getElementById('toast').textContent,/没有ILS汇率/);a.document.querySelector('.swipe.left').click();await tick();const search=a.document.getElementById('search');search.value='ILS';search.dispatchEvent(new a.window.Event('input'));assert.equal(a.document.querySelectorAll('#currencyList .currency').length,0);search.value='日本';search.dispatchEvent(new a.window.Event('input'));a.document.querySelector('#currencyList .currency').click();await tick();assert.equal(a.saves.at(-1).codes[0],'JPY');assert.equal(a.saves.at(-1).amount,100);assert.equal(a.saves.at(-1).base,'CNY');}finally{await a.close();}});
test('缺失基准金额保留，不捏造基准替换折算；需显式点可用行再替换',async()=>{const a=await boot({config:{codes:['ILS','CNY','CAD','EUR','GBP','AUD'],base:'ILS',amount:100}});try{assert.equal(a.document.querySelector('.row.active .amount').textContent,'100');assert.equal(a.document.querySelector('.row:not(.active) .amount').textContent,'—');a.document.querySelector('.swipe.left').click();await tick();choose(a,'日本');await tick();assert.equal(a.page,'selector');assert.match(a.document.getElementById('toast').textContent,/不能折算金额/);assert.equal(a.saves.length,0);await a.pop();a.document.querySelectorAll('.rowContent')[1].click();await tick();assert.equal(a.saves.at(-1).base,'CNY');assert.equal(a.saves.at(-1).amount,100);a.document.querySelector('.swipe.left').click();await tick();choose(a,'日本');await tick();assert.equal(a.saves.at(-1).codes[0],'JPY');assert.equal(a.saves.at(-1).base,'CNY');}finally{await a.close();}});

test('修改货币默认值后主页金额立即同步为新默认值',async()=>{const a=await boot();try{await a.click('settings');await a.click('setting-defaultAmount');const btns=[...a.document.querySelectorAll('#choiceRows button')];const b=btns.find(x=>x.textContent.includes('1,000'));b.click();await tick();assert.equal(a.saves.at(-1).amount,1000);await a.pop();assert.equal(a.page,'home');assert.equal(a.document.querySelector('.row.active .amount').textContent,'1000');}finally{await a.close();}});

test('每次启动主页金额回到设置默认金额：主页改金额后重启、默认值改动后重启、缺省回退，且币种/设置不变',async()=>{
 const codes=['JPY','CNY','CAD','EUR','GBP','AUD'],settings={...plain(Core.normalizeSettings(null)),defaultAmount:1000,decimals:4,symbols:false};
 const first=await boot({config:{codes,base:'CNY',amount:100},settings});let saved;
 try{assert.equal(first.document.querySelector('.row.active .amount').textContent,'1000');key(first,'7');key(first,'+');key(first,'8');await first.click('equals');assert.equal(first.document.querySelector('.row.active .amount').textContent,'15');saved=first.saves.filter(v=>v.codes).at(-1);assert.equal(saved.amount,15);}finally{await first.close();}
 const second=await boot({config:saved,settings});
 try{assert.equal(second.document.querySelector('.row.active .amount').textContent,'1000');assert.equal(second.document.querySelector('.row.active .code').textContent,'CNY');assert.deepEqual([...second.document.querySelectorAll('.row .code')].map(e=>e.textContent),codes);assert.equal(second.saves.length,0);}finally{await second.close();}
 const changed=await boot({config:saved,settings:{...settings,defaultAmount:10}});
 try{assert.equal(changed.document.querySelector('.row.active .amount').textContent,'10');}finally{await changed.close();}
 const fallback=await boot({config:{...saved,amount:77},settings:{decimals:99}});
 try{assert.equal(fallback.document.querySelector('.row.active .amount').textContent,'100');assert.deepEqual([...fallback.document.querySelectorAll('.row .code')].map(e=>e.textContent),codes);}finally{await fallback.close();}
});

test('汇率详情走势图采用圆滑二次贝塞尔过渡、圆角衔接且无过冲，保留2点与1点边界',async()=>{
 const series=[
  ['2026-01-01T18:00:00.000Z',1.0802],
  ['2026-01-01T21:00:00.000Z',1.0818],
  ['2026-01-02T11:00:00.000Z',1.0818],
  ['2026-01-02T12:00:00.000Z',1.0790],
  ['2026-01-02T13:00:00.000Z',1.0762],
  ['2026-01-02T14:00:00.000Z',1.0778],
  ['2026-01-02T15:00:00.000Z',1.0755],
  ['2026-01-02T16:00:00.000Z',1.0764],
 ];
 const a=await boot({intraday:v=>series.map(([date,rate])=>({date,base:v.base,quote:v.quote,rate}))});
 try{
  a.document.querySelector('.swipe.right').click();await tick();
  assert.equal(a.page,'detail');
  const paths=[...a.document.querySelectorAll('#chart path')];
  assert.equal(a.document.querySelectorAll('#chart circle').length,0,'曲线末端不绘制圆点及光晕');
  assert.equal(paths.length,2);
  const [area,line]=paths,d=line.getAttribute('d');
  assert.equal(line.getAttribute('stroke-linecap'),'round');
  assert.equal(line.getAttribute('stroke-linejoin'),'round');
  assert.doesNotMatch(d,/NaN|Infinity/);
  const quads=[...d.matchAll(/Q(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)];
  assert.equal(quads.length,series.length-2);
  assert.ok(area.getAttribute('d').startsWith(d+' L'));
  // 所有路径控制点与端点 x 严格非递减、y 严格留在绘图有效区间内（凸包内永不过冲）。
  const coords=[...d.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map(m=>[Number(m[1]),Number(m[2])]);
  assert.ok(coords.length>=series.length);
  for(let i=0;i<coords.length;i++){
   const [x,y]=coords[i];
   assert.ok(x>=11.99&&x<=348.01,`x越界: ${x}`);
   assert.ok(y>=24.99&&y<=190.01,`y越界: ${y}`);
   if(i>0)assert.ok(x>=coords[i-1][0]-0.02,`x回退: ${coords[i-1][0]} -> ${x}`);
  }
  // 单点历史（默认 history 仅1条）仍绘制圆点不报错
  a.document.querySelectorAll('#periods button')[2].click();await tick();
  assert.equal(a.document.querySelectorAll('#chart circle').length,1);
  assert.equal(a.document.querySelectorAll('#chart path').length,0);
 }finally{await a.close();}
 // 两点场景仍正常生成路径
 const two=await boot();
 try{
  two.document.querySelector('.swipe.right').click();await tick();
  const paths=[...two.document.querySelectorAll('#chart path')];
  assert.equal(two.document.querySelectorAll('#chart circle').length,0,'曲线末端不绘制圆点及光晕');
  assert.equal(paths.length,2);
  assert.match(paths[1].getAttribute('d'),/^M[\d.]+,[\d.]+ L[\d.]+,[\d.]+$/);
 }finally{await two.close();}
});

test('离线状态切到无缓存失败源不残留离线缓存字样，同源重刷期间保留已有换算金额不闪空',async()=>{
 let finish;const delay=new Promise(r=>finish=r);
 const a=await boot({offline:true,errorSources:['er'],delayLatest:'fawaz-pages',delay});
 try{
  assert.match(a.document.getElementById('source').textContent,/离线缓存/);
  await a.click('settings');await a.click('setting-source');
  a.document.querySelectorAll('#choiceRows button')[Core.SOURCES.findIndex(s=>s.key==='er')].click();await tick();
  await a.pop();assert.equal(a.page,'home');
  assert.match(a.document.getElementById('source').textContent,/暂无数据/);
  assert.doesNotMatch(a.document.getElementById('source').textContent,/离线缓存/);
 }finally{finish({value:fixture,offline:false,warning:'',fetchedAt:Date.now()});await a.close();}
 // 同源重刷进行中不提前清空已有同源快照
 let finishRefresh,useDelay=false;const refreshPromise=new Promise(r=>finishRefresh=r);
 const b=await boot({snapshots:{ecb:fixture}});
 try{
  const before=b.document.querySelector('.row:not(.active) .amount').textContent;
  assert.notEqual(before,'—');
  const origPost=b.window.webkit.messageHandlers.exchange.postMessage;
  b.window.webkit.messageHandlers.exchange.postMessage=m=>{
   if(m.action==='latest'&&useDelay){refreshPromise.then(v=>b.window.__exchangeReply({id:m.id,ok:true,value:v}));return;}
   return origPost(m);
  };
  useDelay=true;
  const realNow=Date.now;Date.now=()=>realNow()+30000;
  try{Object.defineProperty(b.document,'visibilityState',{value:'visible',configurable:true});b.document.dispatchEvent(new b.window.Event('visibilitychange'));}finally{Date.now=realNow;}
  assert.equal(b.document.querySelector('.row:not(.active) .amount').textContent,before);
  finishRefresh({value:fixture,offline:false,warning:'',fetchedAt:Date.now()});await tick();
  assert.equal(b.document.querySelector('.row:not(.active) .amount').textContent,before);
 }finally{await b.close();}
});

test('兼容模式刷新中进入详情：回包后同步更新现价，失败则清空旧报价并保留错误提示',async()=>{
 for(const ok of [true,false]){
  const a=await boot();try{
   const w=a.window,d=a.document,handler=w.webkit.messageHandlers.exchange,post=handler.postMessage;let finish;
   handler.postMessage=m=>{
    if(m.action!=='latest')return post(m);
    finish=()=>w.__exchangeReply({id:m.id,ok,value:{value:{date:'2026-01-03',rates:{...fixture.rates,CNY:9.6}}},error:'刷新失败且没有缓存'});
   };
   const now=w.Date.now;
   try{w.Date.now=()=>now()+30000;Object.defineProperty(d,'visibilityState',{value:'visible',configurable:true});d.dispatchEvent(new w.Event('visibilitychange'));}finally{w.Date.now=now;}
   d.querySelector('.swipe.right').click();await tick();
   assert.match(d.getElementById('historyStatus').textContent,/正在刷新/);
   finish();await tick();
   assert.equal(d.getElementById('unitDetail'),null);
   assert.equal(d.getElementById('bigAmount').textContent,ok?'800.00CNY':'—');
   d.querySelectorAll('#periods button')[2].click();await tick();
   if(ok)assert.equal(a.requests.filter(r=>r.action==='history').at(-1).value.end,'2026-01-03');
   else{assert.match(d.getElementById('historyStatus').textContent,/没有缓存/);assert.equal(d.getElementById('chart').childElementCount,0);}
  }finally{await a.close();}
 }
});
test('基准换币不按错误算式之前的有效金额结算；其他行仍可更换且保留算式',async()=>{
 for(const keys of ['1÷0','1÷0.1⌫⌫']){
  const a=await boot();try{
   for(const k of keys)key(a,k);await a.click('equals');
   const d=a.document,count=a.saves.length;
   assert.match(d.getElementById('toast').textContent,/不能除以零/);
   d.querySelector('.row.active .swipe.left').click();choose(a,'JPY');await tick();
   assert.equal(a.page,'selector');assert.equal(a.saves.length,count);assert.match(d.getElementById('toast').textContent,/不能除以零/);
   await a.pop();assert.equal(d.getElementById('expression').textContent,'1÷0 CNY');
   d.querySelector('.swipe.left').click();choose(a,'JPY');await tick();
   assert.equal(a.page,'home');assert.equal(a.saves.at(-1).codes[0],'JPY');assert.equal(d.getElementById('expression').textContent,'1÷0 CNY');
  }finally{await a.close();}
 }
});
test('极小非零金额在换算、详情、统计和滑查中显示界限；真零及输入保持原样',async()=>{
 const a=await boot({snapshot:{...fixture,rates:{...fixture.rates,USD:0.0000084}},intraday:({base,quote})=>['00','01'].map(h=>({date:`2026-01-02T${h}:00:00.000Z`,base,quote,rate:0.000001}))});
 try{
  const d=a.document,usd=()=>d.querySelector('.amount').textContent;
  assert.equal(usd(),'<0.01');key(a,'0');assert.equal(usd(),'0.00');
  key(a,'-');key(a,'1');assert.equal(usd(),'>-0.01');assert.equal(d.querySelector('.active .amount').textContent,'0-1');
  d.querySelector('.row.active .swipe.right').click();await tick();
  assert.equal(d.getElementById('bigAmount').textContent,'<0.01USD');
  assert.deepEqual([...d.querySelectorAll('#stats strong')].map(e=>e.textContent),['<0.01','<0.01','<0.01','+0.00%']);
  d.getElementById('chart').getBoundingClientRect=()=>({left:0,width:360});
  d.getElementById('plot').dispatchEvent(new a.window.PointerEvent('pointermove',{clientX:12}));
  assert.match(d.getElementById('cursor').textContent,/<0\.01$/);
 }finally{await a.close();}
});
test('币种索引以非吸顶锚点跳转，点击和拖动使用实际字母区域',async()=>{
 const a=await boot();
 try{
  a.document.querySelector('.swipe.left').click();await tick();
  const list=a.document.getElementById('currencyList'),index=a.document.getElementById('letterIndex'),bubble=a.document.getElementById('letterBubble');
  const letters=[...index.children];
  index.getBoundingClientRect=()=>({top:94,height:letters.length*14+12});
  letters.forEach((letter,i)=>{letter.getBoundingClientRect=()=>({top:100+i*14,bottom:114+i*14});});
  const clickAt=(type,label)=>{
   const i=letters.findIndex(el=>el.textContent===label);assert.ok(i>=0);
   index.dispatchEvent(new a.window.PointerEvent(type,{clientY:100+i*14+1,pointerId:1}));
  };
  for(const [key,y] of [['common',0],['M',220],['Y',720]]){
   const heading=list.querySelector(`.groupTitle[data-key="${key}"]`),anchor=heading.previousElementSibling;
   assert.ok(anchor.classList.contains('groupAnchor'));
   Object.defineProperty(anchor,'offsetTop',{value:y});
   Object.defineProperty(heading,'offsetTop',{get:()=>list.scrollTop});
  }
  list.scrollTop=720;
  for(const [type,letter,y] of [['pointerdown','M',220],['pointermove','Y',720],['pointermove','#',0]]){
   clickAt(type,letter);assert.equal(list.scrollTop,y);assert.equal(bubble.textContent,letter);
  }
  clickAt('pointerup','#');assert.ok(bubble.classList.contains('hidden'));
 }finally{await a.close();}
});

test('桌面小组件只在换算设置中读取，独立选币、周期、间隔和预览刷新',async()=>{
 const a=await boot();try{
  assert.ok(!a.requests.some(r=>r.action==='widgetConfig'));
  const before=a.document.getElementById('rows').textContent;
  await a.click('settings');
  const select=id=>a.document.querySelector(`#widgetRows #${id} select`);
  assert.equal(select('amount'),null);assert.match(a.document.querySelector('#widgetRows #base small').textContent,/按默认值 100 换算/);
  assert.equal(select('days').children.length,6);assert.equal(select('minutes').children.length,3);
  for(const [id,value] of [['base','CNY'],['quote','JPY'],['days','30'],['minutes','120']]){
   const el=select(id);el.value=value;el.dispatchEvent(new a.window.Event('change'));await tick();
  }
  assert.deepEqual(a.requests.filter(r=>r.action==='widgetSave').at(-1).value,{base:'CNY',quote:'JPY',days:30,minutes:120});
  await a.click('widgetPreview');await a.click('widgetRefresh');
  assert.deepEqual(a.requests.slice(-3).map(r=>r.action),['widgetPreview','widgetConfig','widgetRefresh']);
  await a.pop();assert.equal(a.document.getElementById('rows').textContent,before);assert.equal(a.saves.length,0);
  await a.click('settings');assert.equal(select('quote').value,'JPY');
 }finally{await a.close();}
});

test('灰显金额仅可退掉追加的运算符，下一位数字仍替换默认值',async()=>{
 const a=await boot({settings:{...plain(Core.normalizeSettings(null)),defaultAmount:1000}});
 try{
  for(const op of ['+','-','×','÷']){
   key(a,op);key(a,'⌫');key(a,'⌫');
   assert.equal(a.document.getElementById('expression').textContent,'1000 CNY');
   assert.equal(a.document.getElementById('rows').classList.contains('edited'),false);
  }
  key(a,'4');assert.equal(a.document.getElementById('expression').textContent,'4 CNY');
 }finally{await a.close();}
});
test('单点保留高低均值但不虚报涨跌，两点同价才显示零涨跌',async()=>{
 const a=await boot({intraday:({base,quote})=>['00','01'].map(h=>({date:`2026-01-02T${h}:00:00.000Z`,base,quote,rate:2}))});
 try{
  a.document.querySelector('.swipe.right').click();await tick();
  const values=()=>[...a.document.querySelectorAll('#stats strong')].map(e=>e.textContent);
  assert.equal(values()[3],'+0.00%');a.document.querySelectorAll('#periods button')[2].click();await tick();
  assert.deepEqual(values(),['700.00','700.00','700.00','—']);
 }finally{await a.close();}
});

test('主页不显示基准文字，选中状态随行切换，详情实际报价与走势分开，涨跌只显示在底部统计',async()=>{
 const a=await boot();try{
  const d=a.document;
  assert.doesNotMatch(d.getElementById('rows').textContent,/基准/);
  assert.equal(d.querySelector('.row.active .rowContent').getAttribute('aria-pressed'),'true');
  assert.equal(d.querySelector('.row.active .flag').dataset.country,'CN');
  d.querySelector('.rowContent').click();await tick();
  assert.doesNotMatch(d.getElementById('rows').textContent,/基准/);
  assert.equal(d.querySelectorAll('.rowContent[aria-pressed=true]').length,1);
  assert.equal(d.querySelector('.row.active .code').textContent,'USD');
  assert.equal(d.querySelector('.row.active .flag').dataset.country,'US');
  d.querySelector('.swipe.right').click();await tick();
  assert.deepEqual([...d.querySelector('.market').children].map(el=>el.id),['pair','bigAmount']);
  assert.equal(d.getElementById('bigAmount').textContent,'700.00CNY');
  assert.equal(d.getElementById('changeBadge'),null);
  assert.equal(d.querySelector('#stats>div:last-child strong').textContent,'+50.00%');
  assert.equal(d.querySelectorAll('#stats svg').length,0);
  assert.deepEqual([...d.querySelectorAll('#stats label')].map(e=>e.textContent),['最高','最低','平均','涨跌']);
  d.querySelectorAll('#periods button')[2].click();await tick();
  assert.doesNotMatch(d.querySelector('.market').textContent,/%/);
  assert.equal(d.querySelector('#stats>div:last-child strong').textContent,'—');
 }finally{await a.close();}
});
test('详情涨跌百分比随金额小数位设置，百分比不随本金缩放',async()=>{
 for(const [decimals,positive,negative] of [[0,'+2%','-2%'],[2,'+1.68%','-1.68%'],[4,'+1.6789%','-1.6789%']]){
  const settings={...plain(Core.normalizeSettings(null)),defaultAmount:10,decimals};
  const a=await boot({settings,intraday:({base,quote,hours})=>[1,hours===24?1.016789:.983211].map((rate,i)=>({base,quote,rate,date:`2026-01-02T0${i}:00:00.000Z`}))});
  try{
   const d=a.document;d.querySelector('.swipe.right').click();await tick();
   assert.equal(d.querySelector('#stats>div:last-child strong').textContent,positive);
   d.querySelectorAll('#periods button')[1].click();await tick();
   assert.equal(d.querySelector('#stats>div:last-child strong').textContent,negative);
  }finally{await a.close();}
 }
});
test('详情只显示一处涨跌：深浅色涨红跌绿、持平及单点灰色，不影响其他统计',async()=>{
 for(const [theme,colors] of [['light',['#ce345e','#138348','#656569']],['dark',['#ff81a2','#47d987','#b0b0b3']]]){
  let end=1.003055;
  const a=await boot({theme,intraday:({base,quote})=>[1,end].map((rate,i)=>({date:`2026-01-02T0${i}:00:00.000Z`,base,quote,rate}))});
  try{
   const d=a.document;d.querySelector('style').textContent=readFileSync(root+'web/style.css','utf8');
   d.querySelector('.swipe.right').click();await tick();
   for(const [index,rate,text,color] of [[0,1.003055,'+0.31%',colors[0]],[1,.99,'-1.00%',colors[1]],[0,1,'+0.00%',colors[2]],[2,1,'—',colors[2]]]){
    end=rate;d.querySelectorAll('#periods button')[index].click();await tick();
    const selected=d.querySelector('#periods button.active');
    assert.equal(selected,d.querySelectorAll('#periods button')[index]);
    const style=a.window.getComputedStyle(selected);
    assert.equal(style.color.toLowerCase(),theme==='dark'?'#ff81a2':'#c51d5b');
    assert.equal(style.backgroundColor.toLowerCase(),theme==='dark'?'#303032':'#f5f5f7');
    const values=[...d.querySelectorAll('#stats strong')];assert.equal(values.length,4);
    assert.equal(values[3].textContent,text);assert.equal(a.window.getComputedStyle(values[3]).color.toLowerCase(),color);
    assert.ok(values.slice(0,3).every(v=>!v.className));
    assert.equal(d.querySelector('.quoteLine'),null);
    assert.equal(d.getElementById('bigAmount').textContent,'700.00CNY');
    assert.doesNotMatch(d.querySelector('.market').textContent,/%/);
   }
  }finally{await a.close();}
 }
});
test('滑查不等间距走势按最近实际时间取点，切换周期后清除浮标',async()=>{
 const a=await boot({intraday:({base,quote})=>[0,1,20].map((h,i)=>({base,quote,date:`2026-01-02T${String(h).padStart(2,'0')}:00:00.000Z`,rate:2+i}))});
 try{
  const d=a.document;d.querySelector('.swipe.right').click();await tick();
  d.getElementById('chart').getBoundingClientRect=()=>({left:0,width:360});
  const move=x=>d.getElementById('plot').dispatchEvent(new a.window.PointerEvent('pointermove',{clientX:x}));
  move(40);assert.match(d.getElementById('cursor').textContent,/300\.00$/);
  move(215);assert.match(d.getElementById('cursor').textContent,/400\.00$/);
  d.querySelectorAll('#periods button')[1].click();await tick();assert.ok(d.getElementById('cursor').hidden);
 }finally{await a.close();}
});

test('侧滑面板贴对应外沿：左滑露出右侧详情，右滑露出左侧换币，另一侧始终收起',async()=>{
 const css=readFileSync(root+'web/style.css','utf8');
 assert.match(css,/\.swipe\.right\{[^}]*\bright:0;/);
 assert.match(css,/\.swipe\.left\{[^}]*\bleft:0;/);
 assert.match(css,/\.swipe\{[^}]*color:#fff;/);
 const a=await boot();try{
  const row=a.document.querySelector('.row.active'),content=row.querySelector('.rowContent');
  Object.defineProperty(row,'clientWidth',{value:368});content.setPointerCapture=()=>{};
  const send=(type,x)=>content.dispatchEvent(new a.window.PointerEvent(type,{clientX:x,clientY:30,pointerId:1}));
  for(const [from,to,side,other] of [[330,38,'right','left'],[38,330,'left','right']]){
   send('pointerdown',from);send('pointermove',to);
   assert.equal(row.querySelector('.'+side).style.width,'292px');
   assert.equal(row.querySelector('.'+other).style.width,'');
   assert.equal(content.style.transform,`translateX(${to-from}px)`);
   send('pointercancel',to);assert.equal(row.querySelector('.'+side).style.width,'');
   assert.equal(content.style.transform,'');
  }
 }finally{await a.close();}
});

test('未选中货币双向侧滑隐藏上下分割线，取消或回弹后恢复，纵向滚动不触发',async()=>{
 const css=readFileSync(root+'web/style.css','utf8');
 assert.match(css,/\.row\.swiping::after,\.row:has\(\+\.row\.swiping\)::after\{opacity:0;transition:none\}/);
 assert.match(css,/\.row:not\(:last-child\)::after\{[^}]*transition:opacity 0s \.32s/);
 const a=await boot();try{
  const row=[...a.document.querySelectorAll('.row')].find(r=>r.previousElementSibling&&!r.previousElementSibling.classList.contains('active')&&!r.classList.contains('active')&&r.nextElementSibling);
  const content=row.querySelector('.rowContent');Object.defineProperty(row,'clientWidth',{value:368});content.setPointerCapture=()=>{};
  const send=(type,x,y=30)=>content.dispatchEvent(new a.window.PointerEvent(type,{clientX:x,clientY:y,pointerId:1}));
  send('pointerdown',180);send('pointermove',195,100);assert.ok(!row.classList.contains('swiping'));send('pointerup',195,100);
  for(const [x,end] of [[85,'pointerup'],[280,'pointercancel']]){
   send('pointerdown',180);send('pointermove',x);assert.ok(row.classList.contains('swiping'));
   assert.equal(a.document.querySelectorAll('.row.swiping').length,1);
   send(end,x);assert.ok(!row.classList.contains('swiping'));assert.equal(content.style.transform,'');assert.equal(a.page,'home');
  }
 }finally{await a.close();}
});

test('搜索货币时键盘不触发紧凑布局；仅增加末尾滚动余量，换屏宽后按新尺寸排版',async()=>{
 const a=await boot();try{
  const w=a.window,d=a.document,panel=d.getElementById('selector');
  const resize=(width,height,visible)=>{
   Object.defineProperties(w,{innerWidth:{value:width,configurable:true},innerHeight:{value:height,configurable:true},visualViewport:{value:{scale:1,height:visible},configurable:true}});
   w.dispatchEvent(new w.Event('resize'));
  };
  resize(402,758,758);d.querySelector('.swipe.left').click();await tick();
  d.getElementById('search').focus();
  for(const [height,visible,cover] of [[758,330,428],[330,330,428],[758,758,0]]){
   resize(402,height,visible);
   assert.equal(panel.style.getPropertyValue('--selector-height'),'758px');
   assert.equal(panel.style.getPropertyValue('--keyboard-cover'),cover+'px');
   assert.ok(!panel.classList.contains('compact'));
  }
  resize(758,402,402);
  assert.equal(panel.style.getPropertyValue('--selector-height'),'402px');
  assert.ok(panel.classList.contains('compact'));
 }finally{await a.close();}
});
