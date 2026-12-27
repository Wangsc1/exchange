// 运行真实TSX入口，JSX/宿主为受控模拟，不等于iPhone启动或手势验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {root,loadTS,Core} from './helpers.mjs';
const {NavigationSession}=loadTS('navigation.ts').exports;
const tick=()=>new Promise(r=>setTimeout(r,8));
async function runEntry(mode='success'){
 const calls=[],dialogs=[],errors=[],views=[];let exit,dismiss,finishLatest,render,currentOwner,currentContext,finishSettings,finishReply;const contexts=[];const stateMap=new Map(),mounted=new Set(),nodes=new Map(),effects=new Map();let seen=new Set();
 const done=new Promise(r=>exit=r);
 const React={createElement:(type,props,...children)=>({type,props:{...props,children}})};
 const host={Script:{directory:root,exit:()=>{calls.push('exit');exit();}},VStack:'stack',WebView:'web',Text:'text',Button:'button',NavigationStack:'navigation',useEffect:(effect)=>{const key=currentOwner;seen.add(key);if(!effects.has(key))effects.set(key,effect());},useState:()=>{const key=currentOwner;return [stateMap.get(key)||false,value=>{stateMap.set(key,value);queueMicrotask(()=>render?.());}];},Navigation:{useDismiss:()=>{const context=currentContext;return ()=>{calls.push('dismiss');context.close();};},present:async({element,modalPresentationStyle})=>{
  assert.equal(modalPresentationStyle,'fullScreen');
  calls.push('native-present');if(mode==='present')throw new Error('原生展示异常');
  const rootPresentation=contexts.length===0;let finish;const pending=new Promise(r=>finish=r);const context={element,close:()=>finish()};contexts.push(context);dismiss=context.close;
  function mount(node,owner){if(!node||typeof node!=='object')return;if(typeof node.type==='function'){const next=node.props.id||owner;currentOwner=next;return mount(node.type(node.props),next);}if(node.type==='web'){assert.equal(node.props.controller.disposed,false,'原生WebView挂载时控制器必须存活');}if(node.type==='stack'){nodes.set(owner,node.props);if(!mounted.has(owner)){mounted.add(owner);node.props.onAppear?.();}}for(const c of node.props.children||[])mount(c,owner);if(node.props.navigationDestination?.isPresented)mount(node.props.navigationDestination.content,owner);}
  render=()=>{seen=new Set();for(const c of contexts){currentContext=c;mount(c.element);}for(const [id,cleanup] of effects){if(!seen.has(id)){const view=nodes.get(id)?.children?.[0]?.props.controller;assert.equal(view?.disposed,false,'退出转场仍持有WebView，不能在onChanged中dispose');effects.delete(id);setTimeout(cleanup,0);}}};if(mode!=='appear-timeout')render();
  assert.equal(rootPresentation,true,'所有页面必须共用根presentation');
  if(mode==='root-close'){await tick();const button=nodes.get('root').toolbar.cancellationAction;assert.equal(button.type,'button');assert.equal(button.props.title,'');assert.equal(button.props.systemImage,'xmark');button.props.action();}
  if(mode==='menu-load'){await tick();views[0].handler({id:17,action:'navigate',value:{page:'menu',state:{config:Core.normalizeConfig(null),settings:Core.normalizeSettings(null),expr:'2+',edited:true}}});}
  if(mode==='late-fail'){await tick();views[0].handler({id:15,action:'navigate',value:{page:'invalid',state:{config:Core.normalizeConfig(null),settings:Core.normalizeSettings(null),expr:'2+',edited:true}}});}
  if(mode==='native-navigate'){
   const extendsToBottom=(id,regions='container')=>assert.deepEqual(JSON.parse(JSON.stringify(nodes.get(id).ignoresSafeArea)),{regions,edges:'bottom'});
   extendsToBottom('root');
   const settings=nodes.get('root').toolbar.primaryAction;assert.equal(settings.props.systemImage,'ellipsis');assert.ok(!views[0].evaluations.some(js=>js.includes('__exchangeOpenSettings')));settings.props.action();await tick();assert.equal(views[0].evaluations.at(-1),'window.__exchangeOpenSettings()');
   const state={config:Core.normalizeConfig(null),settings:Core.normalizeSettings(null),snapshot:null,expr:'2+',edited:true};
   await tick();views[0].handler({id:11,action:'navigate',value:{page:'detail',state}});await tick();assert.equal(views.length,2);assert.equal(nodes.get('root').toolbar.cancellationAction.props.systemImage,'xmark');assert.equal(nodes.get('root').toolbar.primaryAction.props.systemImage,'ellipsis');assert.equal(nodes.get('page1').toolbar,undefined);extendsToBottom('page1');
   views[1].handler({id:12,action:'navigate',value:{page:'selector',state:{...state,selection:{kind:'quote',back:'detail'}}}});await tick();assert.equal(views.length,3);assert.equal(nodes.get('page2').toolbar,undefined);extendsToBottom('page2','all');
   nodes.get('root').navigationDestination.onChanged(true);await tick();assert.equal(nodes.get('root').toolbar.cancellationAction.props.systemImage,'xmark');assert.equal(views[0].disposed,false);
   const detail=[...nodes].find(([id])=>id==='page1')[1];detail.navigationDestination.onChanged(true);await tick();assert.equal(views[2].disposed,false);
   detail.navigationDestination.onChanged(false);await tick();assert.equal(views[2].disposed,true);assert.match(views[1].evaluations.at(-1),/__exchangeResume/);
   nodes.get('root').navigationDestination.onChanged(false);await tick();assert.equal(views[1].disposed,true);assert.match(views[0].evaluations.at(-1),/2\+/);assert.equal(nodes.get('root').toolbar.cancellationAction.props.systemImage,'xmark');
   views[0].handler({id:13,action:'navigate',value:{page:'menu',state}});await tick();assert.equal(views.length,4);assert.equal(nodes.get('page3').navigationTitle,'换算设置');assert.equal(nodes.get('root').toolbar.cancellationAction.props.systemImage,'xmark');assert.equal(nodes.get('root').toolbar.primaryAction.props.systemImage,'ellipsis');assert.equal(nodes.get('page3').toolbar,undefined);extendsToBottom('page3');
   assert.equal(nodes.get('root').navigationDestination.isPresented,true);assert.equal(contexts.length,1);assert.equal(views[0].disposed,false);
   nodes.get('root').navigationDestination.onChanged(true);await tick();assert.equal(views[3].disposed,false);
   views[3].handler({id:14,action:'navigate',value:{page:'choices',state:{...state,choiceField:'source'}}});await tick();assert.equal(views.length,5);assert.equal(nodes.get('page3').navigationDestination.isPresented,true);assert.equal(nodes.get('page4').toolbar,undefined);extendsToBottom('page4');assert.equal(contexts.length,1);
   views[4].handler({id:16,action:'saveSettings',value:{...Core.normalizeSettings(null),source:'er',defaultAmount:1000}});await tick();
   views[4].handler({id:18,action:'config'});await tick();nodes.get('page3').navigationDestination.onChanged(false);assert.equal(views[4].disposed,false,'pop回调不得同步销毁原生转场持有的controller');await tick();assert.equal(views[4].disposed,false,'组件卸载后仍等待已发出的原生evaluate结束');finishReply();await tick();assert.equal(views[4].disposed,true);
   nodes.get('root').navigationDestination.onChanged(false);await tick();assert.equal(contexts.length,1);assert.equal(calls.filter(c=>c==='native-present').length,1);assert.equal(views[3].disposed,true);assert.equal(views[0].disposed,false);assert.match(views[0].evaluations.at(-1),/__exchangeResume/);assert.ok(!calls.includes('exit'));assert.equal(nodes.get('root').toolbar.cancellationAction.props.systemImage,'xmark');const oldPage=nodes.get('page3');const oldRootDestination=nodes.get('root').navigationDestination;const count=views.length;oldPage.onAppear();views[3].handler({id:99,action:'navigate',value:{page:'choices',state}});await tick();assert.equal(views.length,count);for(let i=0;i<3;i++){views[0].handler({id:100+i,action:'navigate',value:{page:'menu',state}});await tick();const id='page'+(5+i);const outgoing=nodes.get(id);oldRootDestination.onChanged(false);await tick();assert.equal(nodes.get('root').navigationDestination.isPresented,true,'旧onChanged不得关闭新子页');nodes.get('root').navigationDestination.onChanged(false);outgoing.onAppear();await tick();assert.equal(views.at(-1).disposed,true);}finishSettings();await tick();assert.match(views[0].evaluations.at(-1),/"source":"er"/);assert.match(views[0].evaluations.at(-1),/"needsRefresh":true/);assert.match(views[0].evaluations.at(-1),/"defaultAmount":1000/);dismiss();
  }
  if(mode==='widget-status'){
   views[0].handler({id:26,action:'widgetRefresh'});
   for(let i=0;i<30&&!views[0].evaluations.length;i++)await tick();
   assert.match(views[0].evaluations[0],/上次桌面：走势超时。本次已获取数据并请求重载/);
   assert.deepEqual(calls.filter(s=>s.startsWith('widget-')),['widget-previous','widget-force','widget-reload']);dismiss();
  }
  if(mode==='success'){await tick();const v=views[0];v.handler({id:1,action:'config'});await tick();v.handler({id:2,action:'latest',value:'ecb'});await tick();dismiss();}
  return pending;
 }}};
 if(mode==='missing')delete host.WebView;
 const svc={saveSettings:value=>new Promise(r=>finishSettings=()=>r(value)),readConfig:()=>Core.normalizeConfig(null),latest:()=>new Promise(r=>finishLatest=r)};
 if(mode==='widget-status'){
  host.Widget={reloadAll(){calls.push('widget-reload')}};
  Object.assign(svc,{readWidget:()=>Core.widgetConfig(),readSettings:()=>Core.normalizeSettings(null),
   lastDayIssue:()=>{calls.push('widget-previous');return '走势超时'},
   widgetData:async(w,source,trend,force,budget)=>{assert.deepEqual([w.days,source,trend,force,budget],[1,'ecb',true,true,15000]);calls.push('widget-force');return {records:[{},{}]}}});
 }
 loadTS('index.tsx',{'./service':svc,'./navigation':{NavigationSession},scripting:host},{React,
  WebViewController:function(){calls.push('create');const index=views.length;const v={
   handler:null,evaluations:[],disposed:false,
   addScriptMessageHandler:async(name,f)=>{calls.push('bridge');v.handler=f;if(index===0&&mode==='bridge')throw new Error('消息桥异常');if(index===0&&mode==='timeout')await new Promise(()=>{});},
   loadHTML:async html=>{v.html=html;calls.push('load');assert.match(html,/汇率/);assert.doesNotMatch(html,/\/\* (样式|业务|界面)入口 \*\//);return !(index===0&&mode==='load'||index===1&&mode==='menu-load');},
   present:async options=>{calls.push('fallback-present');assert.equal(options.fullscreen,true);if(mode==='fallback-fail')throw new Error('兼容展示失败');},
   evaluateJavaScript:async js=>{assert.equal(v.disposed,false);v.evaluations.push(js);if(mode==='native-navigate'&&index===4&&js.includes('\"id\":18'))await new Promise(r=>finishReply=()=>{assert.equal(v.disposed,false);r();});},
   dispose:()=>{assert.equal(v.disposed,false);v.disposed=true;calls.push('dispose');}
  };if(mode==='create'&&index===0&&calls.filter(c=>c==='create').length===1)throw new Error('控制器异常');views.push(v);return v;},
  FileManager:{readAsString:async f=>{calls.push('read');if(mode==='files')throw new Error('找不到本地文件');return readFileSync(f,'utf8');}},
  Dialog:{alert:async o=>{dialogs.push(o);calls.push('dialog');}},console:{...console,error:s=>errors.push(s)},queueMicrotask,
  setTimeout:(f,ms)=>setTimeout(f,ms===30000?70:ms),clearTimeout
 });
 await done;if(finishLatest){finishLatest({value:{}});await tick();}
 return {calls,dialogs,errors,views};
}
test('原生壳先展示再安装桥/load，关闭释放一次，迟到网络回复不再访问控制器',async()=>{const r=await runEntry();assert.ok(r.calls.indexOf('native-present')<r.calls.indexOf('load'));assert.equal(r.dialogs.length,0);assert.equal(r.views[0].evaluations.length,1);assert.match(r.views[0].evaluations[0],/__exchangeReply\(\{"id":1,"ok":true/);assert.equal(r.calls.filter(c=>c==='dispose').length,1);assert.equal(r.calls.at(-1),'exit');});
for(const [mode,reason] of [['create','控制器异常'],['bridge','消息桥异常'],['load','页面加载失败'],['present','原生展示异常'],['timeout','等待超过30秒'],['appear-timeout','onAppear等待超过30秒'],['missing','缺少 WebView'],['late-fail','无效页面'],['menu-load','menu本地页面加载失败']])test('原生失败有明确诊断并退回旧WebView '+mode,async()=>{const r=await runEntry(mode);assert.equal(r.dialogs[0].title,'原生导航失败');assert.ok(r.dialogs[0].message.includes(reason));assert.ok(r.calls.includes('fallback-present'));assert.ok(r.calls.indexOf('dialog')<r.calls.indexOf('fallback-present'));assert.equal(r.calls.at(-1),'exit');assert.ok(r.views.every(v=>v.disposed));});
test('缺少本地文件明确错误，不试图展示残缺回退页面',async()=>{const r=await runEntry('files');assert.equal(r.dialogs[0].title,'汇率启动失败');assert.match(r.dialogs[0].message,/读取本地文件/);assert.ok(!r.calls.includes('native-present'));assert.ok(!r.calls.includes('fallback-present'));});

test('真实TSX设置与详情选择共用根栈push/pop、取消不pop、迟到保存同步主页且不关闭整窗',async()=>{const r=await runEntry('native-navigate');assert.equal(r.dialogs.length,0);assert.equal(r.views.length,8);assert.ok(r.views.every(v=>v.disposed));});

test('失败回退带回最近表达式和编辑态，不重置为默认金额',async()=>{const r=await runEntry('late-fail');assert.match(r.views.at(-1).html,/"native":false/);assert.match(r.views.at(-1).html,/"expr":"2\+","edited":true/);});

test('根页X调用整窗dismiss后释放controller并退出；子页无X且返回根页恢复X',async()=>{const r=await runEntry('root-close');assert.equal(r.calls.filter(c=>c==='dismiss').length,1);assert.equal(r.calls.filter(c=>c==='dispose').length,1);assert.ok(r.calls.indexOf('dismiss')<r.calls.indexOf('dispose'));assert.equal(r.calls.at(-1),'exit');assert.equal(r.dialogs.length,0);});

test('设置没有独立模态或自绘返回分支，所有页面沿用同一系统destination',()=>{const source=readFileSync(root+'index.tsx','utf8');assert.equal((source.match(/Navigation\.present\(/g)||[]).length,1);assert.doesNotMatch(source,/presentSettings|SettingsApp|closeSettings|chevron\.left|navigationBarBackButtonHidden/);assert.match(source,/navigationDestination=\{\{isPresented:presented,/);});

test('根页toolbar不依赖presented拆装，子页不声明关闭工具栏，系统负责返回箭头转场',()=>{const source=readFileSync(root+'index.tsx','utf8');assert.match(source,/toolbar=\{id==='root'\?\{/);assert.doesNotMatch(source,/toolbar=\{id==='root'&&!presented/);});

test('设置手动刷新先读取桌面异常，再强制联网并仅请求一次重载，提示区分上次和本次',async()=>{const r=await runEntry('widget-status');assert.equal(r.dialogs.length,0)});
