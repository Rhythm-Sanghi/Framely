from pathlib import Path
import sys
r=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(r/'runtime/lib'))
from PIL import Image,ImageDraw
def sheet(name,files,w,h,n):
 o=Image.new('RGB',(w*n,(h+16)*((len(files)+n-1)//n)),'#808080')
 for i,p in enumerate(files):
  im=Image.open(p)
  im.thumbnail((w,h))
  x=i%n*w;y=i//n*(h+16)
  o.paste(im,(x,y+16))
  ImageDraw.Draw(o).text((x,y),p.stem[:28])
 o.save(r/'proof'/name,quality=91)
a=r/'after'
sheet('public.png',sorted((a/'pages').glob('*1440.jpg')),183,393,5)
sheet('home.png',[a/f'chrome-{w}-{t}-{s}.png' for s in ['web','gallery'] for w,t in [(1440,'light'),(390,'dark')]],365,1190,4)
sheet('shots.png',sorted((a).glob('chrome-390-*-middle.png'))[:3]+[a/f'chrome-390-{k}-last.png' for k in ['motion','captions','trim','looks','formats','lesson']],285,170,3)
for key in ['before','after']:
 for stem,hh in [('390-dark-gallery',825),('390-light-web',845),('320-light-gallery',650)]:
  im=Image.open(r/key/('chrome-'+stem+'.png'))
  im.crop((0,0,im.width,hh)).save(r/key/(stem+'.png'))
