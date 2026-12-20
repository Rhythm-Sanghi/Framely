import av,numpy as np,sys
from pathlib import Path
from collections import Counter
for path in sorted(Path(sys.argv[1]).glob('*')):
 if path.suffix not in ['.webp','.mp4']:continue
 with av.open(str(path)) as m:
  results=[]
  for i,f in enumerate(m.decode(video=0)):
   if f.format.name.startswith('yuv'):a=np.frombuffer(f.planes[0],np.uint8).reshape(-1,f.planes[0].line_size)[:f.height,:f.width]
   else:a=f.to_ndarray(format='gray')
   edges=[a[:6,16:-16],a[:-7:-1,16:-16],a[16:-16,:6].T,a[16:-16,:-7:-1].T]
   results.append(np.array([np.median(e[:,::7],axis=1) for e in edges]))
   if i==0:print(path.name,f.width,f.height,results[0][:,:4].astype(int).tolist(),flush=True)
  data=np.array(results)
  print(len(data),'maxDelta',abs(data[:,:,0]-data[:,:,1]).max(axis=0),'frames>6',np.count_nonzero(abs(data[:,:,0]-data[:,:,1])>6,axis=0),flush=True)
