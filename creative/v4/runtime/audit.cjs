const pw=require('../../../video_free/node_modules/playwright'),fs=require('fs'),path=require('path'),{pathToFileURL}=require('url')
const [, ,phase='before',engine='chrome',task='all']=process.argv
const old=phase==='before', base='http://127.0.0.1:'+(old?47652:47655)+'/',root=path.resolve(__dirname,'..'),folder=root+'/'+phase+'/', gallery=pathToFileURL(path.join(root,old?'../Final-Approval/index.html':'index.html')).href
const widths=[390,1440,320,375,430,768,1024,1920],clips=['focus','motion','captions','looks','trim','formats','lesson']
;(async()=>{const b=await pw[engine==='chrome'?'chromium':engine].launch(engine==='chrome'?{channel:'chrome'}:{})
try{console.log(b.version());let p=await b.newPage({serviceWorkers:'block',reducedMotion:'reduce'});p.setDefaultTimeout(12000)
p.on('pageerror',e=>console.log('ERROR',e.message.slice(0,160)))
let net=[];p.on('request',q=>{if(q.url().includes('.mp4'))net.push(q.url())})
const load=async(url,w,t)=>{await p.setViewportSize({width:w,height:w<500?850:w===768?1024:960});await p.emulateMedia({colorScheme:t});net=[];await p.goto(url);await p.locator('h1').first().waitFor();await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.getBoundingClientRect().top<innerHeight).map(i=>i.decode().catch(()=>{})))})}
const shot=async(n,full=false)=>p.screenshot({path:folder+engine+'-'+n+'.png',fullPage:full,animations:'disabled'})
const geometry=async l=>l.evaluate(x=>{let r=x.getBoundingClientRect(),cs=getComputedStyle(x);return [r.x,r.width,r.height,cs.borderRadius,cs.overflow,cs.boxShadow]})
if(task!=='layout'){
for(let w of engine==='chrome'?[390,1440]:[390,1440]){
const theme=w===390?'light':'dark';await load(base,w,theme);console.log('eager',net.length)
for(let [i,k] of clips.entries()){
if(i)await p.locator('.v4-choice button').nth(i-1).click()
const el=p.locator((i?'.v4-detail':'.v4-intro')+' .v4-window'),v=el.locator('video'),prefix=w+'-'+k
await el.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await el.locator('img').first().evaluate(i=>i.decode());await p.mouse.move(1,1)
const get=async stage=>{const r=await el.boundingBox();await p.screenshot({path:folder+engine+'-'+prefix+'-'+stage+'.png',clip:{x:Math.floor(r.x)-6,y:Math.floor(r.y)-6,width:Math.ceil(r.width)+13,height:Math.ceil(r.height)+13}})}
console.log(prefix,JSON.stringify(await geometry(el)));await get('poster')
await el.locator('button').first().click();await v.evaluate(async e=>{if(e.paused||e.readyState<2)await new Promise((r,j)=>{e.addEventListener('playing',r,{once:true});e.addEventListener('error',()=>j(Error('decode')),{once:true})})})
await p.waitForFunction(s=>document.querySelector(s).currentTime>.12,(i?'.v4-detail':'.v4-intro')+' video')
for(const [stage,t] of [['first',0],['middle',.6],['last',1]]){
await v.evaluate(async(e,t)=>{e.pause();let time=Math.min(e.duration-.015,e.duration*t);if(e.currentTime!==time){e.currentTime=time;await new Promise(r=>e.addEventListener('seeked',r,{once:true}))}},t);await p.mouse.move(1,1);await get(stage)}
console.log('played',prefix,await v.evaluate(e=>[e.currentTime,e.duration,e.videoWidth,e.videoHeight]))
}
}}
if(task!=='players'){
for(let theme of ['light','dark'])for(let w of widths){
for(let [site,url] of [['web',base],['gallery',gallery]]){
await load(url,w,theme);let name=w+'-'+theme+'-'+site
console.log(name,await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.querySelector('.home-page')?.dataset.theme||getComputedStyle(document.body).backgroundColor,document.querySelectorAll('video').length]))
await p.evaluate(()=>Promise.all([...document.images].map(i=>{i.loading='eager';return i.decode().catch(()=>console.error(i.src))})));await shot(name,true)
if(site==='web'&&w===390){const trigger=p.locator('[aria-controls*=mobile],button[aria-label*="menu" i]').first();if(await trigger.isVisible()){await trigger.click();await shot(name+'-menu');await p.keyboard.press('Escape')}}
}}}
}finally{await b.close()}})().catch(e=>{console.log('FAIL',e.message.slice(0,550));process.exitCode=1})
