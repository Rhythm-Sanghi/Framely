"""Materialize public review sources next to the restored private library without replacing it."""
from pathlib import Path
import json,shutil,hashlib
src=Path(__file__).resolve().parent
parent=src.parents[2]
orig=parent/'Framely-V4-Owner-Review'/'Visual-Review'
dst=orig.parent/'Working-Review'
if dst.exists(): raise SystemExit('Working-Review already exists. Preserve it and choose a new folder name in this script.')
for k,sha in json.loads((src/'media.json').read_text())['hashes'].items():
    p=(orig.parent/'Preview' if k=='current' else orig)/'media'/(k+'.mp4')
    if hashlib.sha256(p.read_bytes()).hexdigest()!=sha: raise ValueError(p)
for d in ['frames','proof','before','after','media']:
    shutil.copytree(orig/d,dst/d)
for d in ['runtime','overlay']:
    shutil.copytree(src/d,dst/d)
for f in ['index.html','issues.html','media.json']:
    shutil.copyfile(src/f,dst/f)
print(dst)
