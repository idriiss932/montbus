#!/usr/bin/env python3
"""Assemble le site : python3 build.py  ->  site prêt à publier à la racine du dépôt.

src/template.html + style.css + engine.js + app/*.js (un fichier par thème, assemblés dans l'ordre)  ->  index.html (tout en un seul fichier, chargement rapide)
src/sw.template.js                                  ->  sw.js (le numéro de version change si le contenu change)
src/assets/*  et  src/vendor/*                      ->  copiés tels quels (icônes, manifest, bibliothèque de carte)
Le numéro de version dépend du contenu : même sources = même version (pas de fausse « mise à jour » sur les téléphones).
"""
import hashlib, os, re, shutil, subprocess, sys

here = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(here, 'src'); D = here
read = lambda *p: open(os.path.join(S, *p), encoding='utf-8').read()

def minify_css(css):
    """Minification prudente : commentaires et indentation seulement (aucun risque sur calc(), sélecteurs, etc.)."""
    css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
    out = []
    for line in css.splitlines():
        line = line.strip()
        if line: out.append(line)
    css = ''.join(l if l[-1] in '{};,' else l + ' ' for l in out)
    css = re.sub(r'\s*([{};])\s*', r'\1', css)
    return css.strip()

def assemble_app():
    """src/app/NN-*.js sont concaténés dans l'ordre du nom, dans une seule fonction (ils partagent la même portée)."""
    d = os.path.join(S, 'app')
    parts = [open(os.path.join(d, f), encoding='utf-8').read() for f in sorted(os.listdir(d)) if f.endswith('.js')]
    return "(function(){\n'use strict';\n" + ''.join(parts) + '})();\n'

tpl = read('template.html'); css = minify_css(read('style.css')); eng = read('engine.js'); app = assemble_app(); swt = read('sw.template.js')
for name, code in (('engine', eng), ('app', app)):
    if '</script' in code.lower(): sys.exit('ERREUR : "</script" dans %s.js casserait la page' % name)

html = tpl.replace('%%STYLE%%', css).replace('%%ENGINE%%', eng).replace('%%APP%%', app)
manifest = open(os.path.join(S, 'assets', 'manifest.webmanifest'), 'rb').read()
build = hashlib.sha1((html + swt).encode() + manifest).hexdigest()[:10]
html = html.replace('%%BUILD%%', build)
left = re.findall(r'%%\w+%%', html)
if left: sys.exit('ERREUR : marqueurs non remplacés : %s' % left)

open(os.path.join(D, 'index.html'), 'w', encoding='utf-8').write(html)
open(os.path.join(D, 'sw.js'), 'w', encoding='utf-8').write(swt.replace('__BUILD__', build))
for f in os.listdir(os.path.join(S, 'assets')): shutil.copy(os.path.join(S, 'assets', f), D)
vend = os.path.join(S, 'vendor')
if os.path.isdir(vend):
    os.makedirs(os.path.join(D, 'vendor'), exist_ok=True)
    for f in os.listdir(vend): shutil.copy(os.path.join(vend, f), os.path.join(D, 'vendor', f))
open(os.path.join(D, '.nojekyll'), 'w').write('')

# vérification de syntaxe des scripts si Node est disponible (échec = build refusé)
node = shutil.which('node')
if node:
    for name, code in (('engine.js', eng), ('app (src/app/*.js)', app), ('sw.template.js', swt)):
        tmp = os.path.join(D, '.check.js'); open(tmp, 'w', encoding='utf-8').write(code)
        r = subprocess.run([node, '--check', tmp], capture_output=True, text=True)
        os.remove(tmp)
        if r.returncode: sys.exit('ERREUR de syntaxe dans %s :\n%s' % (name, r.stderr))
print('build', build, '·', len(html) // 1024, 'Ko')
