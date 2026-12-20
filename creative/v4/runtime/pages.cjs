const {chromium}=require('../../../video_free/node_modules/playwright'),fs=require('fs'),path=require('path')
const phase=process.argv[2],root=path.resolve(__dirname,'..'),dest=root+'/'+phase+'/pages/',url='http://127.0.0.1:'+(phase==='before'?47652:47655)+'/'
fs.mkdirSync(dest,{recursive:true})
const names=fs.readdirSync(root+'/../Final-Approval/site').filter(k=>fs.existsSync(root+'/../Final-Approval/site/'+k+'/index.html'))
;(async()=>{const b=await chromium.launch({channel:'chrome'});try{
let p=await b.newPage({serviceWorkers:'block',reducedMotion:'reduce'});p.setDefaultTimeout(8000)
for(let k of names){try{
await p.goto(url+k+'/');await p.evaluate(()=>document.fonts.ready)
for(let theme of ['light','dark']){await p.emulateMedia({colorScheme:theme});await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
for(let width of [1440,390,320,375,430,768,1024,1920]){
await p.setViewportSize({width,height:900});const stats=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.documentElement.dataset.theme,getComputedStyle(document.body).backgroundColor,document.querySelectorAll('[data-video-src]').length,[...document.querySelectorAll('img')].filter(e=>e.complete&&!e.naturalWidth).length])
console.log(k,width,theme,JSON.stringify(stats))
if((theme==='light'&&width===1440)||(theme==='dark'&&width===390))await p.screenshot({path:dest+k+'-'+width+'.jpg',quality:84,fullPage:true})
}}
await p.setViewportSize({width:390,height:850})
for(let [i,el] of (await p.locator('[data-video-src]').all()).entries()){
await el.evaluate(x=>x.scrollIntoView({block:'center'}));await el.locator('button').first().click()
await el.locator('video').evaluate(async v=>{if(v.currentTime<.05)await new Promise((r,j)=>{v.addEventListener('timeupdate',r,{once:true});setTimeout(()=>j(Error('play')),5000)});v.pause()})
await el.screenshot({path:dest+k+'-'+i+'.png'})
}
}catch(e){console.log('ERROR',k,e.message.slice(0,200))}}
}finally{await b.close()}})()
