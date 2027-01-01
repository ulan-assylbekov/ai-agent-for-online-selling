// Runs the Code nodes outside n8n against an in-memory copy of the demo sheet.
const fs=require('fs'),{DateTime}=require('luxon');
const {execSync}=require('child_process');
const src=Object.fromEntries(['parse','prepare','check','common','rules','time','list'].map(f=>[f,fs.readFileSync(__dirname+'/../workflow/src/'+f+'.js','utf8')]));
for(const f of ['rules','time'])src[f]=src[f].replace('//COMMON',()=>f==='time'?src.common.replace("$('Read shop data')","$('Read orders')"):src.common);
const base=JSON.parse(execSync('python3 '+__dirname+'/read_sheet.py'));
let W,clock,uid=1,msgs;
const reset=()=>{W=JSON.parse(JSON.stringify(base));clock=DateTime.fromISO('2026-12-30T13:00',{zone:'Asia/Almaty'});msgs=[]};
const col=l=>[...l].reduce((a,c)=>a*26+c.charCodeAt(0)-64,0)-1;
function run(code,input,nodes){const f=new Function('$','$input','$now','DateTime',code);const w=a=>({all:()=>a,first:()=>a[0],itemMatching:i=>a[i]});return f(n=>w(nodes[n]),w(input),clock,DateTime)}
function step(updates,ai){ // ai: array per event
  const nodes={'Get updates':[{json:{result:updates}}],'Read shop data':[{json:{valueRanges:Object.entries(W).map(([k,v])=>({range:k+'!A1:Z99',values:v}))}}]};
  nodes['Parse messages']=run(src.parse,[],nodes); if(!nodes['Parse messages'].length)return{calls:[]};
  nodes['Prepare AI request']=run(src.prepare,[],nodes);
  const inp=nodes['Prepare AI request'].map((p,i)=>({json:p.json.route==='rules'?p.json:ai&&ai[i]!==undefined?{candidates:[{content:{parts:[{text:JSON.stringify(ai[i])}]}}]}:{error:'x'}}));
  nodes['Check AI answer']=run(src.check,inp,nodes);
  const plan=run(src.rules,nodes['Check AI answer'],nodes)[0].json;
  for(const d of plan.data){const m=d.range.match(/^(\w+)!([A-Z]+)(\d+)$/);const t=W[m[1]];while(t.length<m[3])t.push([]);t[m[3]-1][col(m[2])]=d.values[0][0]}
  plan.route=nodes['Prepare AI request'].map(x=>x.json.route);plan.calls.forEach(c=>{c.body.chat_id&&msgs.push(c)});return plan}
function timer(){const nodes={'Read orders':[{json:{valueRanges:Object.entries(W).map(([k,v])=>({range:k+'!A1:Z99',values:v}))}}]};const plan=run(src.time,nodes['Read orders'],nodes)[0].json;
  for(const d of plan.data){const m=d.range.match(/^(\w+)!([A-Z]+)(\d+)$/);const t=W[m[1]];while(t.length<m[3])t.push([]);t[m[3]-1][col(m[2])]=d.values[0][0]}return plan}
const cust=(o)=>({update_id:uid++,message:{message_id:uid,chat:{id:111,type:'private'},from:{first_name:'Ann',username:'ann_x'},...o}});
const text=(t,ai)=>step([cust({text:t})],[ai]);
const btn=(data,chat=111)=>step([{update_id:uid++,callback_query:{id:'q',data,from:{username:chat===111?'ann_x':'boss'},message:{message_id:9,chat:{id:chat}}}}]);
const photo=(r,extra={})=>step([cust({photo:[{file_id:'F'+uid,file_size:9}],...extra})],[r]);
const staffReply=(t,to)=>step([{update_id:uid++,message:{message_id:77,chat:{id:-555,type:'group'},text:t,reply_to_message:{text:to}}}]);
const last=(p,m='sendMessage')=>p.calls.filter(c=>c.method===m).map(c=>`[${c.body.chat_id===undefined?'':c.body.chat_id}] ${c.body.text||''}`+(c.body.reply_markup?' '+JSON.stringify(c.body.reply_markup.inline_keyboard.flat().map(b=>b.callback_data)):'')).join('\n   ');
const rows=(n)=>{const[h,...b]=W[n];return b.map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])))};
module.exports={timer,msgs:()=>msgs,reset,text,btn,photo,staffReply,last,rows,step,cust,tick:m=>{clock=clock.plus({minutes:m})},get W(){return W},set W(v){W=v},now:()=>clock.toFormat('yyyy-MM-dd HH:mm')};
