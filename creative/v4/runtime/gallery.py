from pathlib import Path
import json,hashlib,re
r=Path(__file__).resolve().parents[1];f=r.parent/'Final-Approval'
s=(f/'index.html').read_text(encoding='utf8')
clips={p.stem:hashlib.sha256(p.read_bytes()).hexdigest() for p in (r/'media').glob('*.mp4')}
clips['current']=hashlib.sha256((r.parent/'Preview/media/current.mp4').read_bytes()).hexdigest()
(r/'media.json').write_text(json.dumps(dict(revision='911d3f2',hashes=clips,focus=dict(frames=375,source='First two Studio cuts unchanged. Third cut uses source lesson frames 122 through 271 inclusive.',fps=30),formats='Meridian raw canvas setting changes starting 0.7 s, 9 s, full Studio frame 1920 x 1080',motion='Printed progress strip removed from lower matte',captions='Printed progress strip removed from lower matte'),indent=2))
s=s.replace('framely.v4.web.911d3f2','framely.v4.visual.911d3f2.r2').replace('47652','47655').replace('Website showcase','Website showcase · Second cut').replace('Meridian · 15 s','Meridian · 12.5 s').replace('865 KB','1.27 MB').replace('13.8','11.8').replace('Source continuity','Compare the cut').replace('450 frames','375 frames').replace('frame 47','frame 122').replace('Review the handoff','Check the transition').replace('The edit shows Museum at 27,680. The finished lesson starts on All lines at 123,460. Does the restart read clearly?','At 7.5 seconds the lesson opens on the same Museum total as Studio. Watch the change from 27,680 weekday trips to 33,400 at the weekend.').replace('“Try the demo” still opens the release checklist. Choose whether that sample should match the story before adopting Meridian.','“Try the demo” opens the editable Meridian lesson. The alternate hero shows the previous product example.').replace('The phone poster starts close on the chart and pulls back to the full editor on Play. Check caption size and the space taken by native controls.','The cover uses the opening frame. Check the labels below the player and compare the same scene at three widths.').replace('The transport bar can cover the trim on a phone. Consider a full-screen placement.','Check the split and ripple delete with the controls below the footage.').replace('The release checklist breaks the Meridian story. Keep only if the comparison justifies the change.','Compare the live Meridian canvas across landscape, square and portrait before reframing.').replace('Read the instructions with controls visible and hidden.','Check the timed instructions at phone width.').replace('The existing checklist footage also needs clearance if retained.','The alternate checklist hero needs separate clearance if retained.').replace('Baseline notes','Visual issue register').replace('README.md','issues.html').replace('The 7.5 s cut starts at frame 122','The 7.5 s cut starts at frame 122')
s=s.replace('video,img{','img{').replace('#primary{background:#151933}','').replace('video{aspect-ratio:16/9;background:#171931}','').replace('#heroArea video{margin:12px 0}','#versions{margin-bottom:14px}').replace('article p{font-size:14px;min-height:4.7em}','article p{font-size:14px;min-height:6.3em}article{display:flex;flex-direction:column}article nav{margin-top:auto}')
s=s.replace('</style><body>',"""header nav a,article nav a,footer nav a{display:inline-flex;align-items:center;min-height:44px}
@media(prefers-color-scheme:dark){:root{color-scheme:dark}body{background:#101014;color:#faf9f6}aside,article,button,select,textarea,input#reviewer{background:#1c1c24;color:#f4f3f8;border-color:#41414c!important}a,summary,small,.eyebrow,#result{color:#b6c2ff}p,figcaption{color:#c5c5ce}header,section{border-color:#383842}#status{background:#282c44;color:#c6ceff}framely-film{--film-accent:#aab8ff!important}}
@media(max-width:500px){header nav{order:3;width:100%}header nav a{font-size:13px}header{padding:14px 0 4px}#versions{gap:5px}#versions button{font-size:13px;padding:8px}article p{min-height:0}}
</style><link rel="stylesheet" href="overlay/film.css"><script src="overlay/film.js"></script><body>""")
s=s.replace('<span id="status">Private review</span>','<a href="issues.html" id="status">Visual audit ↗</a>')
s=re.sub(r'<video id="primary".*?</video>', '<div id="primary"></div>',s)
s=re.sub(r'<video playsinline.*?</video>',"""<framely-film data-clip="'+k+'" data-label="'+title+'" data-poster="'+root+k+'.webp" data-src="'+root+k+'.mp4" data-seconds="'+durations[k]+'"></framely-film>""",s)
s=s.replace("const keys=","const durations={motion:13.267,captions:10.067,looks:8,trim:8,formats:9,lesson:16.1};const keys=")
s=s.replace("video=$(\u0022#primary\u0022)","slot=$('#primary')")
s=re.sub(r"document.querySelectorAll\('video'\).*?\n","",s)
s=s[:s.index("Array.from($('#versions')")]+"""function choose(i){
pick($('#versions'),i)
const path=i?'../Preview/media/current':root+'focus'
const film=document.createElement('framely-film')
Object.assign(film.dataset,{clip:i?'current':'focus',seconds:i?15:12.5,poster:path+'.webp',src:path+'.mp4',label:i?'Release checklist':'Meridian Lines'})
if(!i)film.dataset.small=root+'focus-small.webp'
slot.replaceChildren(film)
$('#file').href=path+'.mp4';$('#meta').textContent=i?'1280 × 720 · 30 fps · 999 KB':'1600 × 900 · 30 fps · 1.27 MB'
$('#beats').style.display=i?'none':'flex'}
Array.from($('#versions').children).forEach((b,i)=>b.onclick=()=>choose(i));choose(0)
for(const b of $('#beats').children)b.onclick=()=>{const film=slot.firstChild;film.video.pause();film.seek(Number(b.dataset.t))}
"""+s[s.index(";[['proposed'"):]
s=s.replace('select, textarea, input','select, textarea, input:not([type=range])').replace("Framely-website-911d3f2.json","Framely-website-911d3f2-r2.json")
s=re.sub('files:\\{[^}]+\\}',"files:"+json.dumps(clips),s)
(r/'index.html').write_text(s,encoding='utf8')
