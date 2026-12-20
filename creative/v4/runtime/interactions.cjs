const {chromium}=require('../../../video_free/node_modules/playwright'),path=require('path'),fs=require('fs'),{pathToFileURL}=require('url')
const root=path.resolve(__dirname,'..'),url='http://127.0.0.1:47655/'
;(async()=>{const b=await chromium.launch({channel:'chrome'});try{
let p=await b.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});p.setDefaultTimeout(5000)
p.on('pageerror',e=>console.log('ERROR',e.message.slice(0,180)))
const audit=async name=>{await p.addScriptTag({path:path.resolve(__dirname,'../../../rc-review/node_modules/axe-core/axe.min.js')});console.log(name,JSON.stringify(await p.evaluate(async()=>(await axe.run({runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa']})).violations.map(i=>[i.id,i.nodes.length,i.nodes[0].target,i.nodes[0].failureSummary.slice(0,170)]))))}
for(let [phase,port] of [['before',47652],['after',47655]]){
await p.route('**/focus.mp4',async r=>{await new Promise(r=>setTimeout(r,1200));await r.abort()})
await p.goto('http://127.0.0.1:'+port+'/');await p.waitForSelector('.v4-intro img');await p.evaluate(()=>document.fonts.ready)
let el=p.locator('.v4-intro');await el.locator('button').first().click();await p.waitForTimeout(240);await el.screenshot({path:root+'/'+phase+'/loading.png'})
await p.waitForTimeout(1100);console.log(phase,await el.innerText());await p.unrouteAll({behavior:'wait'})
await p.goto('http://127.0.0.1:'+port+'/');let demo=p.getByText(/try the demo/i).first()
console.log('demo',await demo.count());if(await demo.count()){await demo.click();await p.waitForTimeout(2600);console.log((await p.innerText('body')).slice(0,130));await p.screenshot({path:root+'/'+phase+'/demo.png'})}}
await p.goto(url);await p.waitForSelector('framely-film');await audit('home')
let hit=p.locator('.v4-hit').first();await hit.press('Space');await p.waitForFunction(()=>document.querySelector('video').currentTime>.15)
await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>document.querySelector('video').paused)
for(let key of ['Home','ArrowRight','End','Home']){await p.locator('.v4-bar input').first().press(key);await p.waitForTimeout(230);console.log(key,await p.locator('video').first().evaluate(v=>v.currentTime))}
await p.locator('.v4-expand').first().click();await p.waitForTimeout(250);console.log('full',await p.evaluate(async()=>{if(document.fullscreenElement){await document.exitFullscreen();return true}}))
await p.emulateMedia({colorScheme:'dark'});await audit('active dark')
await p.goto(pathToFileURL(root+'/index.html').href);await audit('gallery')
for(let i of [1,0])await p.locator('#versions button').nth(i).click()
await p.locator('#beats button').nth(2).click();await p.waitForTimeout(650);console.log('seek',await p.locator('#primary video').evaluate(v=>[v.currentTime,v.readyState,v.error?.message]))
for(let x of await p.locator('#stages button').all()){await x.click();await p.evaluate(()=>Promise.all([...document.querySelectorAll('#proof img')].map(i=>i.decode())))}
await p.selectOption('#focus',{index:1});await p.reload();console.log('restore',await p.inputValue('#focus'))
let pending=p.waitForEvent('download');await p.click('#export');let rec=JSON.parse(fs.readFileSync(await (await pending).path()));console.log('export',rec.published,rec.values.focus,Object.keys(rec.values).length)
}finally{await b.close()}})()
