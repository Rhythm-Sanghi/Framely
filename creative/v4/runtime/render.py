from pathlib import Path
import subprocess,sys,shutil
r=Path(__file__).resolve().parents[1];o=r.parent;v=o.parent/'Framely-Media-Studio-V4'
src=o/'Final-Approval/site/media/meridian';d=r/'media';d.mkdir(exist_ok=True)
def run(*a):subprocess.run([sys.argv[1],'-nostdin','-loglevel','error','-y','-filter_complex_threads','2','-filter_threads','2',*map(str,a)],check=True)
def video(k,*a):
 print(k,flush=True)
 run(*a,'-an','-c:v','libx264','-threads','4','-preset','medium','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',d/(k+'.mp4'))
graph='[0:v]split=2[a][b];[a]trim=start_frame=447:end_frame=558,setpts=PTS-STARTPTS,scale=1600:900:flags=lanczos,setsar=1[a1];[b]trim=start_frame=603:end_frame=717,setpts=PTS-STARTPTS,scale=1600:900:flags=lanczos,setsar=1[b1];[1:v]trim=start_frame=122:end_frame=272,setpts=PTS-STARTPTS,scale=1600:900:flags=lanczos,setsar=1[c1];[a1][b1][c1]concat=n=3:v=1:a=0,format=yuv420p[out]'
video('focus','-i',v/'14-Premium/Clean/Meridian-edit-QHD.mp4','-i',src/'lesson.mp4','-filter_complex',graph,'-map','[out]','-r',30)
video('formats','-ss','0.7','-i',v/'02-Raw-Masters/formats-v4.mp4','-t','9','-vf','setsar=1,fps=30')
for k in ['motion','captions']:
 # Authored segment ticks occupy rows 787–790 on the blank matte below the screen ending at row 768.
 video(k,'-i',src/(k+'.mp4'),'-vf','fillborders=bottom=34:mode=smear')
for k in ['trim','lesson','looks']:shutil.copyfile(src/(k+'.mp4'),d/(k+'.mp4'))
for k in ['focus','motion','captions','formats','looks','trim','lesson','focus-small']:
 w=640 if k=='focus-small' else 1280 if k=='focus' else 1088
 run('-i',d/(k.split('-')[0]+'.mp4'),'-frames:v',1,'-vf',f'scale={w}:-1:flags=lanczos','-quality','90','-compression_level','5',d/(k+'.webp'))
print('ready')
