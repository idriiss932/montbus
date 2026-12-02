#!/usr/bin/env python3
"""Assemble le site : python3 build.py  ->  dossier docs/ prêt à publier."""
import hashlib, os, shutil
here=os.path.dirname(os.path.abspath(__file__)); S=os.path.join(here,'src'); D=os.path.join(here,'docs')
tpl=open(os.path.join(S,'template.html'),encoding='utf-8').read()
eng=open(os.path.join(S,'engine.js'),encoding='utf-8').read()
html=tpl.replace('%%ENGINE%%','<script id="engine">'+eng+'</script>')
build=hashlib.sha1(html.encode()).hexdigest()[:10]
html=html.replace('__BUILD__',build)
os.makedirs(D,exist_ok=True)
open(os.path.join(D,'index.html'),'w',encoding='utf-8').write(html)
sw=open(os.path.join(S,'sw.template.js'),encoding='utf-8').read().replace('__BUILD__',build)
open(os.path.join(D,'sw.js'),'w',encoding='utf-8').write(sw)
for f in os.listdir(os.path.join(S,'assets')): shutil.copy(os.path.join(S,'assets',f),D)
open(os.path.join(D,'.nojekyll'),'w').write('')
print('build',build)
