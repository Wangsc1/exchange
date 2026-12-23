import { Button, HStack, Image, RoundedRectangle, Spacer, SVG, Text, VStack, Widget } from 'scripting'
import { PERIODS, SOURCE_MAP, smoothPath, statistics, convert, unitRate, Settings } from './core'
import { readSettings, readWidget, widgetData, WidgetData as Quote } from './service'
import { SwapExchangePair, SetExchangePeriod } from './app_intents'

type DC = { light: string; dark: string }
const C = (light: string, dark: string): DC => ({ light, dark })

// 与 App 卡片相同的雾蓝 / 深夜蓝渐变，背景独立铺满组件。
const gradient = (from:string,to:string) => ({
  gradient:[{color:from,location:0.14},{color:to,location:1}],
  startPoint:{x:0,y:0.2}, endPoint:{x:1,y:0.8},
})
const BG = {light:gradient('#FBFCFF','#D2E4FF'),dark:gradient('#17233F','#1B3665')}
const ink=C('#152340','#F3F6FF'),gray=C('#60708B','#A4B3CE')
const blue=C('#265BD5','#96BCFF'),chip=C('#DCEAFF','#223F71')
const card=C('#FFFFFF','#18233B'),track=C('#DFE8F7','#10203A')
const highlight=C('#C51D5B','#FF81A2'),line=C('#D3DFF3','#31466A')
const full={maxWidth:'infinity',maxHeight:'infinity'} as const
type WidgetData=Quote & {settings:Settings; principal:string; result:string; money:(n:number)=>string}
function percent(n:number){return `${n>=0?'+':''}${n.toFixed(4)}%`}
function tint(n:number){return n===0?gray:n>0?blue:C('#CE345E','#FF81A2')}
function stamp(date:string){
 if(date.length===10)return `${Number(date.slice(5,7))}月${Number(date.slice(8))}日`
 const d=new Date(date)
 return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
}
function Caption({data}:{data:WidgetData}){
 if(!data.settings.showSource&&!data.offline)return null
 const source=data.source==='ecb'?'欧洲央行':SOURCE_MAP.get(data.source)?.name.replace('Frankfurter · ','')
 const caption=[data.offline?'缓存':'',data.settings.showSource?source:''].filter(Boolean).join(' · ')
 return <HStack spacing={5}>
  <RoundedRectangle cornerRadius={2.5} fill={blue} frame={{width:5,height:5}}/>
  <Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.6}>{caption}</Text>
 </HStack>
}
function Swap({data}:{data:WidgetData}){
 const {base,quote}=data.config
 return <Button buttonStyle="plain" intent={SwapExchangePair(`${base}/${quote}`)}>
  <HStack frame={{width:28,height:28}} background={<RoundedRectangle cornerRadius={14} fill={card}/>}>
   <Image systemName="arrow.up.arrow.down" foregroundStyle={blue} font={14}/>
  </HStack>
 </Button>
}
function PairValues({data,large=false}:{data:WidgetData;large?:boolean}){
 const {base,quote}=data.config
 const small=Widget.family==='systemSmall'
 const codeWidth=large?48:44
 const pairGap=large?2:Math.min(10,Math.max(3,((Widget.displaySize.height||164)-120)/4))
 const row=(code:string,value:string)=>{
  const money=<Text font={large?25:20} fontWeight="bold" monospacedDigit foregroundStyle={ink} lineLimit={1} minScaleFactor={0.35}>{value}</Text>
  const pad=<Spacer minLength={0}/>
  return <HStack spacing={large?8:6} frame={{maxWidth:'infinity',height:large?32:26}}>
   <HStack frame={{width:codeWidth,height:large?28:25}} background={<RoundedRectangle cornerRadius={9} fill={chip}/>}>
    <Text font={large?13:11.5} fontWeight="bold" foregroundStyle={blue} lineLimit={1} minScaleFactor={0.75}>{code}</Text>
   </HStack>
   {large?pad:money}{large?money:pad}
  </HStack>
 }
 const swap=<HStack frame={{width:codeWidth}}><Swap data={data}/></HStack>
 // 小号把剩余高度均分给按钮上下和单位汇率上方，避免留白集中在底部。
 if(small)return <VStack alignment="leading" spacing={0} frame={full}>
  {row(base,data.principal)}<Spacer minLength={0}/>
  {swap}<Spacer minLength={0}/>
  {row(quote,data.result)}<Spacer minLength={0}/>
 </VStack>
 return <VStack alignment="leading" spacing={pairGap} frame={{maxWidth:'infinity'}}>
  {row(base,data.principal)}{swap}{row(quote,data.result)}
 </VStack>
}
function curve(data:WidgetData,width:number,height:number){
 const rows=data.records,first=Date.parse(rows[0].date),span=Date.parse(rows[rows.length-1].date)-first
 const {high,low}=statistics(rows)
 const points=rows.map(r=>[4+(Date.parse(r.date)-first)/(span||1)*(width-9),high===low?height/2:5+(high-r.rate)/(high-low)*(height-10)])
 const d=smoothPath(points),[x,y]=points[points.length-1]
 // 日夜图共用同一路径。只填充曲线以下区域，末端实点标出最后一次观测。
 const svg=(color:string)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${width*3}" height="${height*3}" viewBox="0 0 ${width} ${height}">
  <defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
   <stop offset="0%" stop-color="${color}" stop-opacity=".2"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/>
  </linearGradient></defs>
  <path d="${d} L${x} ${height} H4 Z" fill="url(#area)"/>
  <path d="${d}" fill="none" stroke="${color}" stroke-width="${height>50?2.1:1.7}" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="${x}" cy="${y}" r="4.8" fill="${color}" fill-opacity=".2"/><circle cx="${x}" cy="${y}" r="2.6" fill="${color}"/>
 </svg>`
 return {light:svg('#ef2c73'),dark:svg('#ff6395')}
}
const shortcuts=[{days:1,label:'24小时'},{days:7,label:'7天'},{days:30,label:'1月'}]
function PeriodButtons({days,width,large}:{days:number;width:number;large:boolean}){
 const segment=(width-6)/3.35
 return <HStack spacing={1} padding={2} background={<RoundedRectangle cornerRadius={14} fill={track}/>}>
  {shortcuts.map(item=>{
   const selected=days===item.days
   return <Button key={String(item.days)} buttonStyle="plain" intent={SetExchangePeriod(String(item.days))}>
    <HStack frame={{width:item.days===1?segment*1.35:segment,height:large?22:20}} background={<RoundedRectangle cornerRadius={12} fill={selected?card:track}/>}>
     <Text font={10} fontWeight={selected?"bold":"semibold"} foregroundStyle={selected?highlight:gray} lineLimit={1} minScaleFactor={0.75}>{item.label}</Text>
    </HStack>
   </Button>
  })}
 </HStack>
}
function Trend({data,large,unit}:{data:WidgetData;large:boolean;unit:string}){
 const {days}=data.config,rows=data.records,valid=rows.length>1
 const label=PERIODS.find(p=>p.days===days)!.label
 const period=`${data.staleTrend?'缓存 · ':''}${label}`
 const note=data.staleTrend?period:shortcuts.some(item=>item.days===days)?'':label
 const width=Math.floor(Widget.displaySize.width-(large?36:28))
 const w=large?width:Math.floor(width*.5)
 // 小屏、缓存提示或非快捷周期时先压缩曲线，而不是裁切周期、统计或单位汇率。
 const size=Widget.displaySize.height||(large?376:164)
 const gap=large?5:(note||size<158?4:7)
 const height=large?Math.min(92,Math.max(34,size-302)):Math.min(48,Math.max(16,size-22-74-gap*3-(note?12+gap:0)))
 return <VStack spacing={gap} alignment="leading" frame={{width:w}}>
  {large?<HStack spacing={6}>
   <Text font={11} lineLimit={1} minScaleFactor={0.5} foregroundStyle={gray}>{unit}</Text><Spacer minLength={0}/>
   <PeriodButtons days={days} width={Math.min(150,w*.53)} large/>
  </HStack>:<PeriodButtons days={days} width={w} large={false}/>}
  {large||!note?null:<Text font={9} foregroundStyle={gray} lineLimit={1}>{note}</Text>}
  {valid?<SVG code={curve(data,w,height)} resizable frame={{width:w,height}}/>:<Text font={11} foregroundStyle={gray}>暂无走势</Text>}
  {large?null:<Metrics data={data} compact/>}
  {large?<HStack spacing={2}>
   <Text font={8} foregroundStyle={gray}>{valid?stamp(rows[0].date):''}</Text><Spacer/>
   <Text font={8} foregroundStyle={gray}>{period}</Text><Spacer/>
   <Text font={8} foregroundStyle={gray}>{valid?stamp(rows[rows.length-1].date):''}</Text>
  </HStack>:<Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.55}>{unit}</Text>}
 </VStack>
}
function Metrics({data,compact=false}:{data:WidgetData;compact?:boolean}){
 const stats=data.records.length?statistics(data.records):null
 const scaled=(rate:number)=>data.money(rate*data.settings.defaultAmount)
 const change=stats&&data.records.length>1?stats.change:null
 const cell=(title:string,value:string,color=ink)=>{
  const label=<Text font={compact?9:12} foregroundStyle={gray} lineLimit={1}>{title}</Text>
  const number=<Text font={compact?10:13} fontWeight="semibold" monospacedDigit foregroundStyle={color} lineLimit={1} minScaleFactor={0.45}>{value}</Text>
  return <HStack spacing={compact?1:3} frame={{maxWidth:'infinity'}}>{label}<Spacer minLength={1}/>{number}</HStack>
 }
 const high=cell('最高',stats?scaled(stats.high):'—'),low=cell('最低',stats?scaled(stats.low):'—')
 const average=cell('平均',stats?scaled(stats.average):'—'),delta=cell('涨跌',change===null?'—':percent(change),tint(change??0))
 return <VStack spacing={compact?5:8}>
  <HStack spacing={compact?7:16}>{high}{low}</HStack>
  <HStack spacing={compact?7:16}>{average}{delta}</HStack>
 </VStack>
}
function Face({data}:{data:WidgetData}){
 const {base,quote}=data.config,unit=`1 ${base} = ${unitRate(data.rate)} ${quote}`
 if(Widget.family==='systemSmall')return <VStack alignment="leading" spacing={3} frame={full}>
  <PairValues data={data}/>
  <Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.55}>{unit}</Text><Caption data={data}/>
 </VStack>
 if(Widget.family==='systemMedium')return <HStack spacing={7} frame={full}>
  <VStack alignment="leading" spacing={0} frame={full}>
   <Spacer minLength={0}/><PairValues data={data}/><Spacer minLength={0}/>
   <Caption data={data}/>
  </VStack>
  <RoundedRectangle cornerRadius={0.5} fill={line} frame={{width:0.5,maxHeight:'infinity'}}/>
  <Trend data={data} unit={unit} large={false}/>
 </HStack>
 return <VStack alignment="leading" spacing={3} frame={full}>
  <PairValues data={data} large/><Spacer minLength={2}/>
  <Trend data={data} unit={unit} large/><Spacer minLength={2}/>
  <RoundedRectangle cornerRadius={0.5} fill={line} frame={{maxWidth:'infinity',height:0.5}}/>
  <Spacer minLength={1}/><Metrics data={data}/><Spacer minLength={2}/><Caption data={data}/>
 </VStack>
}
async function run(){
 let minutes=60,view
 try{
  const config=readWidget(),settings=readSettings()
  minutes=config.minutes
  const quote=await widgetData(config,settings.source,Widget.family!=='systemSmall')
  const {defaultAmount,decimals}=settings
  const money=new Intl.NumberFormat('en-US',{minimumFractionDigits:decimals,maximumFractionDigits:decimals}).format
  const result=money(convert(defaultAmount,config.base,config.quote,quote.snapshot))
  const data={...quote,settings,money,result,principal:defaultAmount.toLocaleString('en-US')}
  view=<Face data={data}/>
 }catch{
  view=<Text font={12} foregroundStyle={gray} lineLimit={3}>暂无可用汇率，请在换算设置中检查货币对或刷新</Text>
 }
 // 背景和内容分层，避免内容的内边距也把背景向内缩。
 Widget.present(
  <VStack spacing={0} frame={full} widgetBackground={BG}>
   <VStack spacing={0} frame={full} padding={{horizontal:Widget.family==='systemLarge'?18:14,vertical:11}}>{view}</VStack>
  </VStack>,
  {reloadPolicy:{policy:'after',date:new Date(Date.now()+minutes*60000)}}
 )
}
run()
