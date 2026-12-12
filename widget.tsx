import { Button, HStack, Image, RoundedRectangle, Spacer, SVG, Text, VStack, Widget } from 'scripting'
import { CURRENCY_MAP, PERIODS, SOURCE_MAP, smoothPath, statistics } from './core'
import { readSettings, readWidget, widgetData, WidgetData } from './service'
import { SwapExchangePair } from './app_intents'

const white='#F5F5F7', gray='#A3A3AD', blue='#3985FF', chip='#2C2C2E'
const full={maxWidth:'infinity',maxHeight:'infinity'} as const
const name=(code:string)=>CURRENCY_MAP.get(code)?.name || code
function amount(n:number,unit=false){
 // 小额报价保留有效位，不能把有值的汇率显示成 0.00。
 const precision=unit?5:3
 const digits=Math.max(unit?4:2,precision-1-Math.floor(Math.log10(n)))
 if(digits>12||n>=1e10)return n.toExponential(4)
 return new Intl.NumberFormat('en-US',{minimumFractionDigits:unit?0:2,maximumFractionDigits:digits}).format(n)
}
function stamp(date:string){
 if(date.length===10)return `${Number(date.slice(5,7))}月${Number(date.slice(8))}日`
 const d=new Date(date)
 return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
}
function Caption({data}:{data:WidgetData}){
 const source=data.source==='ecb'?'欧洲央行':SOURCE_MAP.get(data.source)?.name.replace('Frankfurter · ','')
 return <Text font={8.5} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.65}>{`${data.offline?'缓存':'数据'} ${stamp(data.date)} · ${source}`}</Text>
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
function Values({data,large}:{data:WidgetData;large:boolean}){
 const {base,quote}=data.config
 return <VStack alignment="leading" spacing={2}>
  <Label code={base} subtitle={name(base)}/>
  <Text font={large?27:22} fontWeight="semibold" foregroundStyle={white}>1</Text>
  {large?<Spacer frame={{height:6}}/>:<HStack><Spacer/><Swap data={data}/><Spacer/></HStack>}
  <Label code={quote} subtitle={name(quote)}/>
  <Text font={large?29:23} foregroundStyle={blue} fontWeight="semibold" lineLimit={1} minScaleFactor={0.5}>{amount(data.rate)}</Text>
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
 const period=`${data.staleTrend?'缓存 · ':''}${label} · ${days<=7?'Yahoo':'ECB'}`
 const change=valid?statistics(rows).change:0
 const width=Math.floor(Widget.displaySize.width-(large?36:28)),height=large?39:31
 const w=large?width:Math.floor(width*.41)
 return <VStack spacing={3} alignment="leading" frame={{width:w}}>
  {large?null:<Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.7}>{period}</Text>}
  <HStack spacing={4}>
   {large?<Text font={11} lineLimit={1} minScaleFactor={0.5} foregroundStyle={gray}>{unit}</Text>:null}
   {large?<Spacer/>:null}
   <Text font={11} fontWeight="semibold" foregroundStyle={!valid||change===0?gray:change>0?'#42C985':'#F05D5D'} lineLimit={1} minScaleFactor={0.6}>{valid?`${change>0?'+':''}${change.toFixed(2)}%`:'—'}</Text>
  </HStack>
  {valid?<SVG code={curve(data,w,height)} resizable frame={{width:w,height}}/>:<Text font={11} foregroundStyle={gray}>暂无走势</Text>}
  {large?<HStack spacing={2}>
   <Text font={8} foregroundStyle={gray}>{valid?stamp(rows[0].date):''}</Text><Spacer/>
   <Text font={8} foregroundStyle={gray}>{period}</Text><Spacer/>
   <Text font={8} foregroundStyle={gray}>{valid?stamp(rows[rows.length-1].date):''}</Text>
  </HStack>:<Text font={10} foregroundStyle={gray} lineLimit={2} minScaleFactor={0.65}>{unit}</Text>}
  {large?null:<Caption data={data}/>}
 </VStack>
}
function Table({data}:{data:WidgetData}){
 return <HStack spacing={16}>
  {[[10,100,1000],[50,500,5000]].map(col=><VStack key={String(col[0])} spacing={4} frame={{maxWidth:'infinity'}}>
   {col.map(n=><HStack key={String(n)} spacing={3}>
    <Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.6}>{`${n.toLocaleString('en-US')} ${data.config.base}`}</Text>
    <Spacer minLength={1}/><Text font={10} foregroundStyle={white} fontWeight="semibold" lineLimit={1} minScaleFactor={0.55}>{amount(n*data.rate)}</Text>
   </HStack>)}
  </VStack>)}
 </HStack>
}
function Face({data}:{data:WidgetData}){
 const {base,quote}=data.config,unit=`1 ${base} = ${amount(data.rate,true)} ${quote}`
 if(Widget.family==='systemSmall')return <VStack alignment="leading" spacing={3} frame={full}>
  <Label code={base} subtitle="1"/><Spacer/>
  <Text font={34} fontWeight="semibold" foregroundStyle={white} lineLimit={1} minScaleFactor={0.4}>{amount(data.rate)}</Text>
  <Text font={12} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.6}>{name(quote)}</Text><Spacer/>
  <Text font={10} foregroundStyle={gray} lineLimit={1} minScaleFactor={0.55}>{unit}</Text><Caption data={data}/>
 </VStack>
 if(Widget.family==='systemMedium')return <HStack spacing={10} frame={full}>
  <Values data={data} large={false}/><Spacer minLength={0}/><Trend data={data} unit={unit} large={false}/>
 </HStack>
 return <VStack alignment="leading" spacing={3} frame={full}>
  <HStack><Text font={12} foregroundStyle={gray}>汇率换算</Text><Spacer/><Swap data={data}/></HStack>
  <Values data={data} large/><Spacer minLength={2}/>
  <Trend data={data} unit={unit} large/><Spacer minLength={2}/>
  <Table data={data}/><Spacer minLength={2}/><Caption data={data}/>
 </VStack>
}
async function run(){
 let minutes=60,view
 try{
  const config=readWidget(),source=readSettings().source
  minutes=config.minutes
  const data=await widgetData(config,source,Widget.family!=='systemSmall')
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
