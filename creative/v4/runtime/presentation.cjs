const {chromium}=require('../../../video_free/node_modules/playwright'),path=require('path'),fs=require('fs')
const out=path.resolve(__dirname,'../frames')+'/'
fs.mkdirSync(out,{recursive:true})
;(async()=>{const b=await chromium.launch({channel:'chrome'});try{
for(const w of [390,1440,320]){
let p=await b.newPage({viewport:{width:w,height:w===320?740:w===390?844:940},isMobile:w<500,hasTouch:w<500,serviceWorkers:'block'})
p.setDefaultTimeout(15000)
let shot=k=>p.screenshot({path:out+w+'-'+k+'.jpg',quality:95})
for(let [port,key] of [[47651,'current'],[47655,'proposed']]){
await p.goto('http://127.0.0.1:'+port+'/');await p.waitForSelector('h1')
await p.evaluate(async()=>{await document.fonts.ready;await document.querySelector('picture img').decode()});await shot(key)}
const hero=p.locator('.v4-intro framely-film')
await hero.locator('.v4-hit').click()
for(let [k,t] of [['edit',2.45],['zoom',5],['result',8.1],['weekend',11.6]]){
await p.waitForFunction(t=>document.querySelector('.v4-intro video').currentTime>=t,t)
await shot(k)}
await p.waitForFunction(()=>document.querySelector('.v4-intro video').ended)
console.log(w,'complete',await hero.evaluate(e=>[e.video.currentTime,e.video.playbackRate]))
if(w!==320)for(let [i,k] of ['motion','captions','looks','trim','formats','lesson'].entries()){
await p.locator('.v4-choice button').nth(i).click()
let el=p.locator('.v4-detail .meridian-player')
await el.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});let f=el.querySelector('framely-film');f.seek(+f.dataset.seconds*.61)})
await p.waitForFunction(()=>document.querySelector('.v4-detail .decoded'))
await el.screenshot({path:out+w+'-'+k+'.jpg',quality:94})}
await p.close()}
}finally{await b.close()}})()
