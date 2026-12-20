import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
if(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()!=='911d3f29236f0cd8262c5943ee07f02907fdf8c7' || execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim())throw Error('Requires clean 911d3f2 checkout')
import {build} from '../../../video_free/node_modules/vite/dist/node/index.js'
import {copyFileSync,mkdirSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
const preview=resolve('../Framely-V4-Owner-Review/Preview'), out=resolve(fileURLToPath(new URL('../',import.meta.url))), overlay=out+'/overlay/Showcase.tsx'
if(!existsSync('src/components/landing/LandingPage.tsx')||!existsSync(preview+'/placements.json')) throw Error('Run from the media worktree alongside the media folder')
 const resolveDeps={dedupe:['react','react-dom','lucide-react']}; await build({resolve:resolveDeps,build:{outDir:out+'/site',emptyOutDir:false},plugins:[{
 name:'isolated-meridian-preview',enforce:'pre',
 transformIndexHtml:{ order:'pre', handler(html) {
  return html.replaceAll('/media/showcase/campaign/studio-edit.webp','/media/meridian/focus.webp')
    .replaceAll('/media/showcase/campaign/feature-review-mobile.webp','/media/meridian/focus-small.webp')
    .replace('Great recordings. Even better results.','Your screen, in focus.')
 }},
 resolveId(id){if(id==='/review-v4/Showcase')return overlay}, transform(src,id){
  if(!id.endsWith('/components/landing/LandingPage.tsx'))return
  const changed=src.replace("import { HeroProof } from './HeroProof';","import { HeroProof } from '/review-v4/Showcase';")
   .replace("from './ShowcaseGallery';","from '/review-v4/Showcase';")
   .replace('Great recordings.<br /><span>Even better results.</span>','Your screen,<br /><span>in focus.</span>')
   .replace('Record your screen in the browser. <span>Add smooth zooms, captions and a custom frame.</span>','Record a tab, trim the pauses and guide viewers with zooms and captions. All in your browser.')
  if(!changed.includes('Your screen,')||changed.match(/review-v4\/Showcase/g)?.length!==2)throw Error('Landing page changed')
  return {code:changed,map:null}
 }
}]})

const media=out+'/site/media/meridian'
mkdirSync(media,{recursive:true})
for(const key of ['focus','motion','captions','trim','formats','looks','lesson'])
 for(const ext of ['webp','mp4'])copyFileSync(out+'/media/'+key+'.'+ext,media+'/'+key+'.'+ext)
copyFileSync(out+'/media/focus-small.webp',media+'/focus-small.webp')
copyFileSync(resolve('../Framely-Media-Studio-V4/03-Editable-Projects/Meridian-Lines-v4.framely'),media+'/Meridian.framely')
for(const file of ['film.js','film.css'])copyFileSync(out+'/overlay/'+file,out+'/site/'+file)
const {readdirSync,readFileSync,writeFileSync}=await import('node:fs')
for(const dir of readdirSync(out+'/site')){
 const file=out+'/site/'+dir+'/index.html'
 if(!existsSync(file))continue
  let html=readFileSync(file,'utf8')
 if(dir==='for-creators')html=html.replaceAll('/media/showcase/campaign/feature-aspect-ratios.','/media/meridian/formats.').replaceAll('Framely Studio exporting 16:9 landscape and 9:16 portrait versions cleanly from the same recording','Meridian Lines on widescreen, square and portrait canvases').replaceAll('Multi-aspect · Widescreen &amp; Portrait preserved','Canvas shapes').replace('Muted preview','Silent preview').replace('Switch formats freely while keeping separate webcam positioning and legible safe-zone captions intact.','Compare the same chart on four canvases before adjusting the framing for each format.')
 if(html.includes('data-video-src'))writeFileSync(file,html.replace('</head>','<link rel="stylesheet" href="/film.css"><script defer src="/film.js"></script></head>'))
}
