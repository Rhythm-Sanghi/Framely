from pathlib import Path
import sys,numpy as np
r=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(r/'runtime/lib'))
from PIL import Image
files=list((r/'after').glob('*-*-*-*.png'))
hits=[]
count=0
for f in files:
 if f.stem.split('-')[-1] not in ['first','middle','last','poster']:continue
 a=np.asarray(Image.open(f).convert('RGB')).astype(float)
 count+=1
 for side,e in zip(['top','bottom','left','right'],[a,a[::-1],a.transpose(1,0,2),a.transpose(1,0,2)[::-1]]):
  colors=np.median(e[:14,25:-25],axis=1)
  d=np.maximum(0,np.maximum(colors[1:-1]-np.maximum(colors[:-2],colors[2:]),np.minimum(colors[:-2],colors[2:])-colors[1:-1])).max(axis=1)
  if d[3:9].max()>6:hits.append((f.name,side,d[3:9].max(),colors[4:11,0].astype(int)))
print('captures',count,'edge excursions',len(hits))
for hit in hits:print(*hit)
