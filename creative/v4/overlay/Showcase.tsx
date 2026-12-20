import { createElement, useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import './showcase.css'
import './film.css'
import './film.js'

export const SHOWCASE_ARCHIVE = '/media/meridian/Meridian.framely'
const featureList = [
  {id:'motion', label:'Auto-Zoom', title:'Find the moment that changed.', copy:'Review a motion-based suggestion and preview the chart close-up. Analysis time is shortened.', duration:'13s', anchors:['autozoom','zoom']},
  {id:'captions', label:'Captions', title:'Give each step a caption.', copy:'Import written instructions, correct “Museum” and watch the active word change as the lesson plays.', duration:'10s',anchors:['captions','on-device-captions']},
  {id:'looks', label:'Studio Looks', title:'Set the scene.', copy:'Compare two Studio Looks, then switch to a Periwinkle background around the dashboard.', duration:'8s',anchors:['looks']},
  {id:'trim', label:'Timeline', title:'End on the last action.', copy:'Split the recording at the playhead and ripple delete the extra footage.', duration:'8s',anchors:['timeline']},
  {id:'formats',label:'Aspect ratios', title:'Choose a canvas.', copy:'Compare widescreen, square and portrait before reframing the Museum chart.', duration:'9s',anchors:['formats']},
  {id:'lesson',label:'Export',title:'Watch the finished lesson.',copy:'Follow the Museum line from weekday to weekend service. This is the full 1080p MP4 exported by Framely, with written captions.', duration:'16s',anchors:['export']},
]
const prefix='/media/meridian/'
function Proof({id, label, duration, hero=false}:{id:string,label:string,duration:string,hero?:boolean}) {
 const url=prefix+id+'.mp4'
 return <figure className={'meridian-player'+(hero?' v4-intro':'')}>
  {createElement('framely-film',{'data-clip':id,'data-src':url,'data-label':label,'data-seconds':parseFloat(duration),
    'data-small':hero?prefix+'focus-small.webp':undefined,'data-poster':prefix+id+'.webp'})}
  <figcaption>{hero?'Studio edit and exported lesson':id==='lesson'?'Direct Framely export':'Edited demonstration'} · Silent
  <a href={url} target="_blank" rel="noopener noreferrer" aria-label={'Open video · '+label+' in a new tab'}>Open video <ArrowUpRight size={15} aria-hidden="true"/></a></figcaption>
 </figure>
}
export function HeroProof(){
 return <Proof id="focus" label="Change the background, add a manual zoom and watch the finished chart with captions" duration="12.5s" hero/>
}
export function ShowcaseGallery(){
 const [active,set]=useState(0)
 useEffect(()=>{
  function route(){
   const index=featureList.findIndex(f=>f.anchors.some(a=>location.hash==='#example-'+a))
   if(index>=0){set(index);document.getElementById('features')?.scrollIntoView()}
  }
  route();window.addEventListener('hashchange',route)
  return ()=>window.removeEventListener('hashchange',route)
 },[])
 const clip=featureList[active]
 return <section className="v4-show home-width" aria-labelledby="clips-heading" id="features">
  <span id="examples"/><span id="studio"/>
  <p className="v4-path">Record <span>→</span> Refine <span>→</span> Export</p><h2 id="clips-heading">Inside Studio</h2>
  <div role="group" aria-label="Choose a demonstration" className="v4-choice">
   {featureList.map((f,i)=><button key={f.id} aria-pressed={i===active} aria-controls="clip-detail" onClick={()=>set(i)}>{f.label}</button>)}
  </div>
  <div className="v4-detail" id="clip-detail">
    <div aria-live="polite" aria-atomic="true"><h3>{clip.title}</h3><p>{clip.copy}</p></div>
    <Proof key={clip.id} id={clip.id} label={clip.label+' demonstration. '+clip.copy} duration={clip.duration}/>
  </div>
 </section>
}
