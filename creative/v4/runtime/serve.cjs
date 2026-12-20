const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const types={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',mp4:'video/mp4',webm:'video/webm',webmanifest:'application/manifest+json',woff2:'font/woff2',json:'application/json',ico:'image/x-icon',vtt:'text/vtt',wasm:'application/wasm'}
function host(dir,port){
const root=path.resolve(dir)
http.createServer((req,res)=>{
const error=(status)=>{res.writeHead(status);res.end()}
if(!['GET','HEAD'].includes(req.method)||req.headers.host!=='127.0.0.1:'+port)return error(403)
let name;try{name=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname)}catch{return error(400)}
if(name.includes('\\')||name.includes(':')||name.includes('\0'))return error(400)
let file=path.resolve(root,'.'+name+(name.endsWith('/')?'index.html':''))
if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()||!fs.realpathSync(file).startsWith(root+path.sep))return error(404)
let total=fs.statSync(file).size,start=0,end=total-1,code=200
let range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
if(range){start=+range[1];end=range[2]?Math.min(+range[2],end):end;if(start>end)return error(416);res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+total);code=206}
res.writeHead(code,{'Content-Type':types[path.extname(file).slice(1)]||'application/octet-stream','Cache-Control':'no-store','Accept-Ranges':'bytes','Content-Length':end-start+1,'X-Robots-Tag':'noindex'})
if(req.method==='HEAD'||!total)return res.end()
const stream=fs.createReadStream(file,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res)
}).listen(port,'127.0.0.1',()=>console.log('Listening',port))
}
host(path.join(__dirname,'../site'),47655)
