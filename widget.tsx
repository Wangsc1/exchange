import { Button, HStack, Image, RoundedRectangle, Spacer, SVG, Text, VStack, Widget } from 'scripting'
import { CURRENCY_MAP, PERIODS, SOURCE_MAP, smoothPath, statistics, convert, Settings } from './core'
import { readSettings, readWidget, widgetData, WidgetData as Quote } from './service'
import { SwapExchangePair } from './app_intents'

const white='#F5F5F7', gray='#A3A3AD', blue='#3985FF', chip='#2C2C2E'
const full={maxWidth:'infinity',maxHeight:'infinity'} as const
type WidgetData=Quote & {settings:Settings; principal:string; result:string; money:(n:number)=>string}
function name(code:string,data:WidgetData){
 const c=CURRENCY_MAP.get(code)
 return c?c.name+(data.settings.symbols?' '+c.symbol:''):code
}
function unitRate(n:number){
 const digits=Math.max(4,4-Math.floor(Math.log10(n)))
 if(digits>12||n>=1e10)return n.toExponential(4)
 return new Intl.NumberFormat('en-US',{maximumFractionDigits:digits}).format(n)
}
function percent(n:number){return `${n>=0?'+':''}${n.toFixed(4)}%`}
function tint(n:number){return n===0?gray:n>0?'#42C985':'#F05D5D'}
function stamp(date:string){
 if(date.length===10)return `${Number(date.slice(5,7))}月${Number(date.slice(8))}日`
 const d=new Date(date)
 return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
}
function Caption({data}:{data:WidgetData}){
 if(!data.settings.showSource&&!data.offline)return null
 const source=data.source==='ecb'?'欧洲央行':SOURCE_MAP.get(data.source)?.name.replace('Frankfurter · ','')
 return <Text font={8.5} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.65}>{`${data.offline?'缓存':'数据'} ${stamp(data.date)}${data.settings.showSource?' · '+source:''}`}</Text>
}
function Label({code,subtitle}:{code:string;subtitle:string}){
 return <HStack spacing={7}>
  <HStack padding={{horizontal:7,vertical:3}} background={<RoundedRectangle cornerRadius={6} fill={chip}/>}>
   <Text font={11} fontWeight="bold" foregroundStyle={white}>{code}</Text>
  </HStack>
  <Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.65}>{subtitle}</Text>
 </HStack>
}
function Swap({data}:{data:WidgetData}){
 const {base,quote}=data.config
 return <Button buttonStyle="plain" intent={SwapExchangePair(`${base}/${quote}`)}>
  <HStack frame={{width:28,height:28}} background={<RoundedRectangle cornerRadius={14} fill={chip}/>}>
   <Image systemName="arrow.up.arrow.down" foregroundStyle={white} font={14}/>
  </HStack>
 </Button>
}
function MediumValues({data}:{data:WidgetData}){
 const {base,quote}=data.config
 const row=(code:string,value:string,color:string)=><HStack spacing={7} frame={{maxWidth:'infinity',height:30}}>
  <HStack frame={{width:39,height:20}} background={<RoundedRectangle cornerRadius={6} fill={chip}/>}>
   <Text font={11} fontWeight="bold" foregroundStyle={white} lineLimit={1} minScaleFactor={0.75}>{code}</Text>
  </HStack>
  <Text font={22} fontWeight="semibold" foregroundStyle={color} lineLimit={1} minScaleFactor={0.35}>{value}</Text>
  <Spacer minLength={0}/>
 </HStack>
 return <VStack alignment="center" spacing={10} frame={{maxWidth:'infinity'}}>
  {row(base,data.principal,white)}
  <Swap data={data}/>
  {row(quote,data.result,blue)}
 </VStack>
}
function LargeValues({data}:{data:WidgetData}){
 const {base,quote}=data.config
 return <VStack alignment="leading" spacing={2}>
  <Label code={base} subtitle={name(base,data)}/>
  <Text font={27} fontWeight="semibold" foregroundStyle={white} lineLimit={1} minScaleFactor={0.55}>{data.principal}</Text>
  <Spacer frame={{height:6}}/>
  <Label code={quote} subtitle={name(quote,data)}/>
  <Text font={29} foregroundStyle={blue} fontWeight="semibold" lineLimit={1} minScaleFactor={0.5}>{data.result}</Text>
 </VStack>
}
function curve(data:WidgetData,width:number,height:number){
 const rows=data.records,first=Date.parse(rows[0].date),span=Date.parse(rows[rows.length-1].date)-first
 const {high,low}=statistics(rows)
 const points=rows.map(r=>[2+(Date.parse(r.date)-first)/(span||1)*(width-4),high===low?height/2:3+(high-r.rate)/(high-low)*(height-6)])
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width*3}" height="${height*3}" viewBox="0 0 ${width} ${height}"><path d="${smoothPath(points)}" fill="none" stroke="${blue}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
function Trend({data,large,unit}:{data:WidgetData;large:boolean;unit:string}){
 const {days}=data.config,rows=data.records,valid=rows.length>1
 const label=PERIODS.find(p=>p.days===days)!.label
 const period=`${data.staleTrend?'缓存 · ':''}${label}`
 const change=valid?statistics(rows).change:0
 const width=Math.floor(Widget.displaySize.width-(large?36:28)),height=large?39:31
 const w=large?width:Math.floor(width*.41)
 return <VStack spacing={3} alignment="leading" frame={{width:w}}>
  {large?null:<Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.7}>{period}</Text>}
  {large?<Text font={11} lineLimit={1} minScaleFactor={0.5} foregroundStyle={gray}>{unit}</Text>:
   <Text font={11} fontWeight="semibold" foregroundStyle={tint(change)} lineLimit={1} minScaleFactor={0.6}>{valid?percent(change):'—'}</Text>}
  {valid?<SVG code={curve(data,w,height)} resizable frame={{width:w,height}}/>:<Text font={11} foregroundStyle={gray}>暂无走势</Text>}
  {large?<HStack spacing={2}>
   <Text font={8} foregroundStyle={gray}>{valid?stamp(rows[0].date):''}</Text><Spacer/>
   <Text font={8} foregroundStyle={gray}>{period}</Text><Spacer/>
   <Text font={8} foregroundStyle={gray}>{valid?stamp(rows[rows.length-1].date):''}</Text>
  </HStack>:<Text font={10} foregroundStyle={gray} lineLimit={2} minScaleFactor={0.65}>{unit}</Text>}
  {large?null:<Caption data={data}/>}
 </VStack>
}
function Metrics({data}:{data:WidgetData}){
 const stats=data.records.length?statistics(data.records):null
 const scaled=(rate:number)=>data.money(rate*data.settings.defaultAmount)
 const change=stats&&data.records.length>1?stats.change:null
 const cell=(title:string,value:string,color=white)=><HStack spacing={3} frame={{maxWidth:'infinity'}}>
  <Text font={10} foregroundStyle={gray} lineLimit={1}>{title}</Text>
  <Spacer minLength={1}/>
  <Text font={12} fontWeight="semibold" monospacedDigit foregroundStyle={color} lineLimit={1} minScaleFactor={0.45}>{value}</Text>
 </HStack>
 return <VStack spacing={8}>
  <HStack spacing={16}>{cell('最高',stats?scaled(stats.high):'—')}{cell('最低',stats?scaled(stats.low):'—')}</HStack>
  <HStack spacing={16}>{cell('平均',stats?scaled(stats.average):'—')}{cell('涨跌',change===null?'—':percent(change),tint(change??0))}</HStack>
 </VStack>
}
function Face({data}:{data:WidgetData}){
 const {base,quote}=data.config,unit=`1 ${base} = ${unitRate(data.rate)} ${quote}`
 if(Widget.family==='systemSmall')return <VStack alignment="leading" spacing={3} frame={full}>
  <Label code={base} subtitle={data.principal}/><Spacer/>
  <Text font={34} fontWeight="semibold" foregroundStyle={white} lineLimit={1} minScaleFactor={0.4}>{data.result}</Text>
  <Text font={12} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.6}>{name(quote,data)}</Text><Spacer/>
  <Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.55}>{unit}</Text><Caption data={data}/>
 </VStack>
 if(Widget.family==='systemMedium')return <HStack spacing={20} frame={full}>
  <MediumValues data={data}/><Trend data={data} unit={unit} large={false}/>
 </HStack>
 return <VStack alignment="leading" spacing={3} frame={full}>
  <HStack><Text font={12} foregroundStyle={gray}>汇率详情</Text><Spacer/><Swap data={data}/></HStack>
  <LargeValues data={data}/><Spacer minLength={2}/>
  <Trend data={data} unit={unit} large/><Spacer minLength={2}/>
  <Metrics data={data}/><Spacer minLength={2}/><Caption data={data}/>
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
  <VStack spacing={0} frame={full} widgetBackground="#1C1C1E">
   <VStack spacing={0} frame={full} padding={{horizontal:Widget.family==='systemLarge'?18:14,vertical:11}}>{view}</VStack>
  </VStack>,
  {reloadPolicy:{policy:'after',date:new Date(Date.now()+minutes*60000)}}
 )
}
run()
