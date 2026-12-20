// One player for the local approval gallery, the proposed landing and the public page previews.
(() => {
const cues = {
 focus:[[0,'Record the Museum route · 27,680 weekday trips'],[1.2,'Refine · Set a Periwinkle background'],[3.7,'Refine · Add a zoom to the chart'],[7.5,'Export · Museum line, 27,680 weekday trips'],[8.8,'Compare weekend service'],[10.6,'Weekend trips rise to 33,400']],
 lesson:[[0,'Daily ridership · All lines'],[1.6,'Select the Museum line'],[5.4,'Compare the weekend total'],[9.1,'Return to all lines'],[12.3,'Check the weekday peak']],
 captions:[[0,'Import the written instructions'],[2.85,'Correct “Musem” to “Museum”'],[7.45,'Review the corrected caption']],
 motion:[[0,'Analyze motion in the recording'],[3.8,'Review the suggested zooms'],[6.25,'Apply the suggestions'],[9.25,'Preview the chart close-up']],
 formats:[[0,'Widescreen · 16:9'],[41/30,'Square · 1:1'],[129/30,'Portrait · 9:16'],[215/30,'Portrait · 4:5']],
 trim:[[0,'Split the recording at the last action'],[4,'Remove the extra footage with ripple delete']],
 looks:[[0,'Compare Studio Looks'],[4,'Choose a Periwinkle background']]
}
function time(s){return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')}
const icons={play:'M7 4L20 12L7 20Z',pause:'M7 5V19M17 5V19',expand:'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15',sound:'M3 9H7L12 5V19L7 15H3ZM16 9Q19 12 16 15M19 6Q25 12 19 18',mute:'M3 9H7L12 5V19L7 15H3ZM16 9L22 15M22 9L16 15'}
const icon=k=>'<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="'+(k==='pause'?4:2)+'" fill="'+(k==='play'?'currentColor':'none')+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'
class Film extends HTMLElement {
 connectedCallback(){
  if(this.video)return
  const {src,poster,small,label,seconds,clip,sound}=this.dataset
  const name=label||'Demonstration',clock=Number(seconds)||0
  this.innerHTML='<div class="v4-window"><video muted playsinline preload="none"></video><picture><img alt=""></picture><button class="v4-hit" type="button">'+icon('play')+'</button></div><div class="v4-bar"><button type="button" class="v4-toggle"></button><input type="range" min="0" step="0.01" value="0"><span class="v4-clock"></span>'+(sound?'<button type="button" class="v4-sound"></button>':'')+'<button type="button" class="v4-expand">'+icon('expand')+'</button></div><div class="v4-cue"></div><div class="v4-issue" role="alert" hidden>Playback unavailable. <a>Open the original clip</a></div>'
  const $=s=>this.querySelector(s),v=this.video=$('video'),img=$('img'),hit=$('.v4-hit'),btn=$('.v4-toggle'),range=$('input'),expand=$('.v4-expand'),cue=$('.v4-cue'),issue=$('.v4-issue')
  v.muted=true;v.setAttribute('aria-label',name);v.disablePictureInPicture=true
  img.loading=clip==='focus'?'eager':'lazy';if(clip==='focus')img.fetchPriority='high'
  if(small){const source=document.createElement('source');source.media='(max-width:620px)';source.srcset=small;$('picture').prepend(source)}
  if(clip!=='focus'&&this.closest('.v4-detail')&&'IntersectionObserver' in window){
   this.observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){img.src=poster;this.observer.disconnect()}},{rootMargin:'180px'})
   this.observer.observe(this)
  }else img.src=poster
  issue.querySelector('a').href=src
  const labelFor=(node,t)=>{node.setAttribute('aria-label',t+' · '+name);node.title=t}
  labelFor(range,'Seek');labelFor(expand,'Full screen')
  const update=()=>{
   const t=v.currentTime||0,d=v.duration||clock
   range.max=d||1;range.value=t
   const text=time(t)+(d?' / '+time(d):'')
   $('.v4-clock').textContent=text;range.setAttribute('aria-valuetext',text)
   const line=cues[clip]?.filter(([s])=>s<=t).pop()?.[1]||''
   if(cue.textContent!==line)cue.textContent=line
  }
  const state=()=>{
   const action=v.ended?'Replay':v.paused?'Play':'Pause'
   labelFor(hit,action);labelFor(btn,action);btn.innerHTML=icon(v.paused?'play':'pause')
   this.classList.toggle('finished',v.ended);update()
  }
  const ready=()=>{this.classList.add('decoded');this.removeAttribute('aria-busy');update()}
  const load=()=>{if(!v.getAttribute('src')){this.setAttribute('aria-busy','true');v.preload="auto";v.src=src}}
  const error=()=>{issue.hidden=false;this.removeAttribute('aria-busy');this.classList.remove('decoded')}
  const play=()=>{if(!v.paused){v.pause();return}if(v.error)v.removeAttribute('src');issue.hidden=true;load();if(v.ended)v.currentTime=0;v.play().catch(e=>{if(e.name!=='AbortError')error()})}
  this.seek=t=>{load();v.currentTime=Math.max(0,Math.min(t,v.duration||clock||t))}
  range.oninput=()=>this.seek(+range.value)
  range.onkeydown=e=>{if(['ArrowRight','ArrowLeft','End','Home'].includes(e.key)){e.preventDefault();this.seek(e.key==='End'?(v.duration||clock):e.key==='Home'?0:v.currentTime+(e.key==='ArrowRight'?1:-1))}}
  hit.onclick=btn.onclick=play
  v.onloadedmetadata=update;v.onloadeddata=v.onplaying=v.onseeked=ready;v.ontimeupdate=update
  v.onplay=()=>{for(const other of document.querySelectorAll('framely-film video'))if(other!==v)other.pause();state()}
  v.onended=v.onpause=state;v.onerror=error
  if(sound){const audio=$('.v4-sound');const sync=()=>{audio.innerHTML=icon(v.muted?'mute':'sound');labelFor(audio,v.muted?'Unmute':'Mute')};audio.onclick=()=>{v.muted=!v.muted;sync()};sync()}
  this.abort=new AbortController()
  const options={signal:this.abort.signal}
  expand.onclick=async()=>{
   if(document.fullscreenElement===this){await document.exitFullscreen();return}
   try{await this.requestFullscreen();return}catch{}
   if(v.webkitEnterFullscreen&&v.readyState>=1){v.webkitEnterFullscreen();return}
   const dialog=document.createElement('dialog');dialog.className='v4-dialog'
   const close=document.createElement('button');close.textContent='Close';close.onclick=()=>dialog.close()
   const copy=this.cloneNode(false);dialog.append(close,copy);document.body.append(dialog);dialog.showModal()
   const playing=!v.paused;v.pause();if(v.currentTime)copy.seek(v.currentTime)
   if(playing)copy.querySelector('.v4-toggle').click()
   dialog.onclose=()=>{if(copy.video.currentTime)this.seek(copy.video.currentTime);dialog.remove();expand.focus()}
  }
  this.addEventListener('fullscreenchange',()=>labelFor(expand,document.fullscreenElement===this?'Exit full screen':'Full screen'),options)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)v.pause()},options)
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',e=>{if(e.matches)v.pause()},options)
  state()
 }
 disconnectedCallback(){this.observer?.disconnect();this.abort?.abort();this.video?.pause();this.video=null}
}
if(!customElements.get('framely-film'))customElements.define('framely-film',Film)
for(const stage of document.querySelectorAll('.media-stage-body[data-video-src]')){
 const film=document.createElement('framely-film')
 Object.assign(film.dataset,{src:stage.dataset.videoSrc,poster:stage.dataset.videoPoster,label:stage.dataset.videoLabel,sound:/audio-cleanup|captions-on-device/.test(stage.dataset.videoSrc)?'yes':'',clip:stage.dataset.videoSrc.endsWith('/formats.mp4')?'formats':'',seconds:({'formats':9,'feature-audio-cleanup-before':7.4,'feature-audio-cleanup-after':7.4,'feature-captions-on-device':7.8,'feature-autozoom-suggested':6.633,'feature-manual-zoom-cursor':5.567,'feature-cut-the-pause':7.5,'review-queue-finished-wide':5.6,'feature-studio-looks':4.467})[stage.dataset.videoSrc.split('/').pop().split('.')[0]]||0})
 stage.replaceChildren(film)
}
})()
