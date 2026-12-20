"""Local transfer only. Run from the workspace parent, outside the repository."""
import hashlib, json, sys, zipfile, shutil
from pathlib import Path
roots = ['Framely-Media-Studio-V4','Framely-V4-Owner-Review','video_free-media/review-v4','Framely-Media-Studio-V3','Framely-Media-Studio-V4.zip']
if '--campaign' in sys.argv:
    roots=['Framely-Commercial-Studio','Framely-Owner-Revisions']
base = Path.cwd()
def digest(stream):
    return hashlib.file_digest(stream, 'sha256').hexdigest()
def role(name):
    if '--campaign' in sys.argv: return 'Commercial Studio HANDOFF.txt, Resolve project, V4 source media and owner revisions'
    if 'Visual-Review/' in name: return '911d3f2 + Final-Approval + Preview + V4 sources. See docs/V4_ASSET_MANIFEST.md'
    if 'Owner-Review' in name: return 'V4 masters, editable projects, Preview and 911d3f2 baseline'
    if 'Studio-V3' in name: return 'V3 template, raw captures and edit lists per V3 HANDOFF.md'
    if 'review-v4' in name: return 'Historical media worktree at 0def30b'
    return 'V4 HANDOFF.md, 12-Manifests and 14-Premium edit references'
mode=sys.argv[1]
folder=Path(sys.argv[2]).resolve()
manifest=folder/'PRIVATE.json'
archive=folder/'Framely-private.zip'
if mode=='pack':
    folder.mkdir(exist_ok=True)
    assert not manifest.exists() and not archive.exists()
    entries=[]
    with zipfile.ZipFile(archive,'x',allowZip64=True) as z:
        for root in roots:
            p=base/root
            if not p.exists(): raise FileNotFoundError(p)
            for f in sorted(p.rglob('*') if p.is_dir() else [p]):
                if not f.is_file(): continue
                rel=f.relative_to(base).as_posix()
                if f.is_symlink() or not f.resolve().is_relative_to(p.resolve()): raise ValueError(rel)
                with f.open('rb') as stream: sha=digest(stream)
                entries.append(dict(path=rel,original=str(f),bytes=f.stat().st_size,sha256=sha,dependencies=role(rel)))
                z.write(f,rel)
    manifest.write_text(json.dumps(entries,indent=1),encoding='utf8')
    with archive.open('rb') as f: (folder/'SHA256.txt').write_text(digest(f)+'  '+archive.name+'\n')
elif mode not in ['check','restore','verify']: raise SystemExit('pack | check | restore | verify   <private folder>')
entries=json.loads(manifest.read_text(encoding='utf8'))
if mode!='verify':
    with zipfile.ZipFile(archive) as z:
        if len(entries)!=len(z.infolist()): raise ValueError('count mismatch')
        for e in entries:
            name=e['path']
            if not any(name==r or name.startswith(r+'/') for r in roots): raise ValueError(name)
            dest=base/name
            if not dest.resolve().is_relative_to(base): raise ValueError(name)
            with z.open(name) as f:
                if z.getinfo(name).file_size!=e['bytes'] or digest(f)!=e['sha256']: raise ValueError(name)
    if mode=='restore':
        if any((base/r).exists() for r in roots): raise SystemExit('Restore into an empty parent. Original files are protected.')
        with zipfile.ZipFile(archive) as z:
            for e in entries:
                dest=base/e['path']
                dest.parent.mkdir(parents=True,exist_ok=True)
                with z.open(e['path']) as src,dest.open('xb') as out: shutil.copyfileobj(src,out)
if mode!='check':
    for e in entries:
        p=base/e['path']
        with p.open('rb') as f:
            if p.stat().st_size!=e['bytes'] or digest(f)!=e['sha256']: raise ValueError(e['path'])
print(mode,'verified',len(entries),'files',sum(e['bytes'] for e in entries),'bytes')
