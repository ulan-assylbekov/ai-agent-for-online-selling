"""Build workflow/maple-crumb-bot.json from the Code node sources in workflow/src."""
import json, pathlib
HERE=pathlib.Path(__file__).resolve().parent
R=lambda f:(HERE/'src'/f'{f}.js').read_text(encoding='utf-8')
COMMON=R('common')
RULES=R('rules').replace('//COMMON',COMMON.rstrip())
TIME=R('time').replace('//COMMON',COMMON.replace("$('Read shop data')","$('Read orders')").rstrip())
assert "$('Read orders')" in TIME and "$('Read shop data')" not in TIME
nodes=[];con={}
def n(name,t,v,x,y,p,**k): nodes.append(dict(parameters=p,id=name.lower().replace(' ','-').replace('?',''),name=name,type=t,typeVersion=v,position=[x,y],**k))
def link(a,b,out=0,inp=0):
    m=con.setdefault(a,{'main':[]})['main']
    while len(m)<=out:m.append([])
    m[out].append({'node':b,'type':'main','index':inp})
B='n8n-nodes-base.'; H=B+'httpRequest'; SOFT=dict(onError='continueRegularOutput')
TG='https://api.telegram.org/bot{{ $env.TELEGRAM_BOT_TOKEN }}/'
SHEET="{{ $('Config').first().json.sheet_url.match(/\\/d\\/([\\w-]+)/)[1] }}"
cred=lambda c:{'authentication':'predefinedCredentialType','nodeCredentialType':c}
def cond(l,op,r=''): return {'options':{'caseSensitive':True,'leftValue':'','typeValidation':'loose','version':2},'conditions':[{'id':'c1','leftValue':l,'rightValue':r,'operator':op}],'combinator':'and'}
TRUE={'type':'boolean','operation':'true','singleValue':True}; EQ={'type':'string','operation':'equals'}
IF=lambda l:{'conditions':cond(l,TRUE),'looseTypeValidation':True,'options':{}}
Q=lambda **k:{'sendQuery':True,'queryParameters':{'parameters':[{'name':a,'value':b} for a,b in k.items()]}}
n('Every 10 seconds',B+'scheduleTrigger',1.2,-30,300,{'rule':{'interval':[{'field':'seconds','secondsInterval':10}]}})
conf=[('sheet_url','PASTE_GOOGLE_SHEET_LINK_HERE'),('ai_model','gemini-3.1-flash-lite'),('ai_backup_model','gemini-3.5-flash')]
n('Every minute',B+'scheduleTrigger',1.2,-30,820,{'rule':{'interval':[{'field':'minutes','minutesInterval':1}]}})
# Runs wait in a queue, one at a time. A run that waited too long is skipped, so the queue cannot grow and old runs cannot delay customers.
n('On time?',B+'if',2.2,130,300,IF("={{ !$json.timestamp || $now.toMillis() - DateTime.fromISO($json.timestamp).toMillis() < 30000 }}"))
n('Config',B+'set',3.4,290,300,{'assignments':{'assignments':[{'id':f'a{i}','name':a,'value':b,'type':'string'} for i,(a,b) in enumerate(conf,1)]},'options':{}})
n('Timer run?',B+'if',2.2,440,300,IF("={{ $('Every minute').isExecuted }}"))
n('Get updates',H,4.2,600,300,{'url':'='+TG+'getUpdates',**Q(allowed_updates='["message","callback_query"]',timeout='7'),'options':{'timeout':15000}},retryOnFail=True,maxTries=2,waitBetweenTries=1000)
n('New messages?',B+'if',2.2,780,300,IF('={{ $json.result.length > 0 }}'))
n('Mark as read',H,4.2,960,280,{'url':'='+TG+'getUpdates',**Q(offset='={{ $json.result[$json.result.length - 1].update_id + 1 }}',limit='1'),'options':{'timeout':15000}},retryOnFail=True,maxTries=3,waitBetweenTries=1000)
n('Parse messages',B+'code',2,1120,280,{'jsCode':R('parse')})
tabs='&'.join('ranges='+t for t in ['Settings','Branches','Cakes','Stock','Conversations','Orders','System'])
n('Read shop data',H,4.2,1280,280,{'url':'=https://sheets.googleapis.com/v4/spreadsheets/'+SHEET+'/values:batchGet?'+tabs+'&valueRenderOption=UNFORMATTED_VALUE',**cred('googleSheetsOAuth2Api'),'options':{'timeout':15000}},executeOnce=True,alwaysOutputData=True,**SOFT)
n('Read orders',H,4.2,1280,820,dict(nodes[-1]['parameters']),executeOnce=True,alwaysOutputData=True,**SOFT)
n('Time rules',B+'code',2,1500,820,{'jsCode':TIME})
n('Prepare AI request',B+'code',2,1500,280,{'jsCode':R('prepare')})
rule=lambda v:{'conditions':cond('={{ $json.route }}',EQ,v),'renameOutput':True,'outputKey':v}
n('Text or receipt?',B+'switch',3.2,1740,280,{'rules':{'values':[rule('text'),rule('receipt'),rule('rules')]},'options':{}})
def gem(name,x,y,model,parts,timeout,err):
    n(name,H,4.2,x,y,{'method':'POST','url':"=https://generativelanguage.googleapis.com/v1beta/models/{{ $('Config').first().json."+model+" }}:generateContent",**cred('googlePalmApi'),'sendBody':True,'specifyBody':'json','jsonBody':"={{ JSON.stringify({ contents: [{ role: 'user', parts: ["+parts+"] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) }}",'options':{'timeout':timeout}},onError=err)
gem('Understand message',1980,80,'ai_model','{ text: $json.prompt }',15000,'continueErrorOutput')
P="$('Prepare AI request').item.json"
gem('Try backup model',2220,160,'ai_backup_model','{ text: '+P+'.prompt }',15000,'continueRegularOutput')
n('Find receipt file',H,4.2,1980,340,{'url':'='+TG+'getFile',**Q(file_id='={{ $json.file_id }}'),'options':{'timeout':15000}},**SOFT)
n('Download receipt',H,4.2,2180,340,{'url':'=https://api.telegram.org/file/bot{{ $env.TELEGRAM_BOT_TOKEN }}/{{ $json.result.file_path }}','options':{'timeout':20000,'response':{'response':{'responseFormat':'file','outputPropertyName':'data'}}}},**SOFT)
n('Receipt to text',B+'extractFromFile',1,2380,340,{'operation':'binaryToPropery','binaryPropertyName':'data','destinationKey':'data','options':{}},**SOFT)
gem('Read receipt',2580,340,'ai_model','{ inlineData: { mimeType: '+P+'.file_mime, data: $json.data } }, { text: '+P+'.prompt }',30000,'continueRegularOutput')
n('Collect answers',B+'merge',3,2840,260,{'numberInputs':4})
n('Check AI answer',B+'code',2,3040,290,{'jsCode':R('check')})
n('Apply rules',B+'code',2,3240,290,{'jsCode':RULES})
n('Anything to save?',B+'if',2.2,3500,290,IF('={{ $json.data.length > 0 }}'))
n('Save to sheet',H,4.2,3720,200,{'method':'POST','url':'=https://sheets.googleapis.com/v4/spreadsheets/'+SHEET+'/values:batchUpdate',**cred('googleSheetsOAuth2Api'),'sendBody':True,'specifyBody':'json','jsonBody':"={{ JSON.stringify({ valueInputOption: 'RAW', data: $json.data }) }}",'options':{'timeout':15000}},**SOFT)
n('List replies',B+'code',2,3940,290,{'jsCode':R('list')})
n('Send to Telegram',H,4.2,4140,290,{'method':'POST','url':'='+TG+'{{ $json.method }}','sendBody':True,'specifyBody':'json','jsonBody':'={{ JSON.stringify($json.body) }}','options':{'timeout':15000,'batching':{'batch':{'batchSize':1,'batchInterval':300}}}},**SOFT)
def chain(*a):
    for p,q in zip(a,a[1:]): link(p,q)
chain('Every 10 seconds','On time?','Config','Timer run?')
chain('New messages?','Mark as read','Parse messages','Read shop data','Prepare AI request','Text or receipt?','Understand message','Collect answers','Check AI answer','Apply rules','Anything to save?','Save to sheet','List replies','Send to Telegram')
link('Every minute','On time?');link('Timer run?','Read orders',0);link('Timer run?','Get updates',1);chain('Get updates','New messages?');chain('Read orders','Time rules','Anything to save?')
link('Understand message','Try backup model',1);link('Try backup model','Collect answers',0,1)
link('Text or receipt?','Find receipt file',1);chain('Find receipt file','Download receipt','Receipt to text','Read receipt');link('Read receipt','Collect answers',0,2)
link('Text or receipt?','Collect answers',2,3);link('Anything to save?','List replies',1)
def note(i,x,w,t,c): nodes.append(dict(parameters={'content':t,'height':640,'width':w,'color':c},id=f'note-{i}',name=f'Note {i}',type=B+'stickyNote',typeVersion=1,position=[x,-60]))
note(1,-90,1290,'## 1. Trigger\nAsk Telegram for new messages and button clicks, mark them as read, turn them into simple events',4)
note(2,1220,680,'## 2. Shop data\nOne request reads settings, cakes, stock, chats and orders. Then each event gets its route',5)
note(3,1920,860,'## 3. AI\nGemini recognises what the customer wants (15 seconds, then a backup model) and reads payment receipts',3)
note(4,2800,620,'## 4. Business rules\nCheck AI answers. Then apply the rules: stock, time, invoice, receipt checks, staff',6)
note(5,3440,900,'## 5. Output\nSave everything to the Google Sheet in one request, then send replies to the customer and staff',7)
note(6,-90,1990,'## 6. Timers, once a minute\nStatus changes made by staff, payment reminder and automatic cancellation, late Accept, silent chats, daily summary',2)
nodes[-1]['position']=[-90,620];nodes[-1]['parameters']['height']=420
json.dump({'name':'Maple Crumb order bot','nodes':nodes,'connections':con,'settings':{'executionOrder':'v1','timezone':'Asia/Almaty'},'active':False},open(HERE/'maple-crumb-bot.json','w',encoding='utf-8'),indent=2,ensure_ascii=False)
