const {chromium}=require('../../../video_free/node_modules/playwright'),fs=require('fs'),path=require('path'),{pathToFileURL,fileURLToPath}=require('url')
const root=path.resolve(__dirname,'..'),base='http://127.0.0.1:47655/'
;(async()=>{let b=await chromium.launch({channel:'chrome'});try{
let p=await b.newPage({serviceWorkers:'block',reducedMotion:'reduce'});p.setDefaultTimeout(6000)
p.on('pageerror',e=>console.log('ERROR',e.message))
for(let page of ['issues.html','index.html']){
await p.goto(pathToFileURL(root+'/'+page).href)
let links=await p.evaluate(()=>[...document.querySelectorAll('a,img,framely-film')].map(a=>a.href||a.src||new URL(a.dataset.src,location.href).href).filter(x=>x.startsWith('file:')))
console.log(page,links.length,'broken',links.filter(h=>!fs.existsSync(fileURLToPath(h))))
if(page==='issues.html'){
for(let i=0;i<8;i++){await p.selectOption('#Position',{index:i});await p.evaluate(()=>Promise.all([...document.querySelectorAll('#view img')].map(x=>x.decode())))}
for(let w of [320,375,390,430,768,1024,1440,1920]){await p.setViewportSize({width:w,height:840});console.log('audit overflow',w,await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth))}
await p.screenshot({path:root+'/proof/register.png'})
}else{
for(const theme of ['light','dark']){
await p.emulateMedia({colorScheme:theme});await p.evaluate(()=>Promise.all([...document.images].map(i=>{i.loading='eager';return i.decode()})))
for(let w of [320,375,390,430,768,1024,1440,1920]){
await p.setViewportSize({width:w,height:900});await p.screenshot({fullPage:true,path:root+'/after/chrome-'+w+'-'+theme+'-gallery.png'})}}
for(let el of await p.locator('framely-film').all()){await el.locator('.v4-toggle').click();await el.evaluate(e=>new Promise((r,j)=>{e.video.ontimeupdate=()=>{if(e.video.currentTime>0){e.video.pause();r()}};setTimeout(()=>j(Error('play')),3200)}));console.log('gallery played',await el.getAttribute('data-clip'))}
}}
await p.goto(base+'for-creators/')
for(let [width,colorScheme] of [[390,'dark'],[1440,'light']]){await p.emulateMedia({colorScheme});await p.setViewportSize({width,height:900});await p.waitForFunction(t=>document.documentElement.dataset.theme===t,colorScheme);await p.screenshot({fullPage:true,path:root+'/after/pages/for-creators-'+width+'.jpg',quality:87})}
await p.setViewportSize({width:390,height:850});await p.locator('.v4-hit').click();await p.waitForFunction(()=>document.querySelector('video').currentTime>.2);await p.locator('[data-video-src]').screenshot({path:root+'/after/pages/for-creators-0.png'})
await p.goto(base);await p.locator('button[aria-label*="menu" i]').first().click();await p.keyboard.press('Escape');console.log('menu after Escape',await p.locator('button[aria-label*="menu" i]').first().getAttribute('aria-expanded'))
console.log('footer',await p.locator('footer').innerText())
}finally{await b.close()}})()
