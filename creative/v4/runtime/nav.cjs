const {chromium}=require('../../../video_free/node_modules/playwright'),path=require('path')
;(async()=>{let b=await chromium.launch({channel:'chrome'});try{
let p=await b.newPage({serviceWorkers:'block',reducedMotion:'reduce'});p.setDefaultTimeout(4000)
for(let port of [47652,47655]){
let base='http://127.0.0.1:'+port+'/',dir=path.resolve(__dirname,port===47652?'../before':'../after')
await p.goto(base+'404.html')
for(let colorScheme of ['dark','light']){await p.emulateMedia({colorScheme});for(let width of [320,375,390,430,768,1024,1440,1920]){await p.setViewportSize({width,height:850});console.log(port,'404',width,colorScheme,await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth));if([320,1440].includes(width))await p.screenshot({path:dir+'/404-'+width+colorScheme+'.png'})}}
for(let width of [390,1440]){await p.setViewportSize({width,height:850});await p.goto(base);await p.waitForSelector('.v4-intro img');await p.waitForTimeout(490)
console.log(port,width,await p.evaluate(()=>{let a=performance.getEntriesByType('resource');return [a.reduce((r,e)=>r+e.encodedBodySize,0),a.filter(e=>/mp4|framely$/.test(e.name)).length,a.filter(e=>e.name.includes('webp')).map(e=>[e.name,e.encodedBodySize])]}))
if(port===47655){
for(let e of await p.locator('footer button[aria-controls],footer button[aria-label*=tools]').all()){await e.press('Enter');console.log('footer open',await e.evaluate(e=>e.getAttribute('aria-expanded')==='true'));await e.press('Escape');if(await e.evaluate(e=>e.getAttribute('aria-expanded')==='true'))await e.press('Enter')}
let theme=p.locator('header button[aria-label*="mode" i],header button[aria-label*="theme" i]').first();if(await theme.isVisible()){await theme.click();console.log('theme',await p.locator('.home-page').getAttribute('data-theme'));await theme.click()}
let el=p.locator('.v4-intro .v4-window');let a=await el.boundingBox();await el.locator('button').first().click();await p.waitForFunction(()=>document.querySelector('video').currentTime>.1);let z=await el.boundingBox();console.log('size change',z.width-a.width,z.height-a.height);let img=p.locator('.v4-detail img');await img.scrollIntoViewIfNeeded();await p.waitForFunction(()=>document.querySelector('.v4-detail img').naturalWidth>0);console.log('poster decoded',await img.evaluate(i=>i.naturalWidth))
}}}
}finally{await b.close()}})()
