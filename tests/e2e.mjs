// Test de bout en bout dans Chromium (Playwright) : node tests/e2e.mjs [dossier-captures]
// Le réseau est simulé : horaires = flux de test, géocodeurs = réponses fixes, tuiles = style vide. Aucune dépendance externe.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { smallFeed } from './fixture.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv[2] || null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const AXE = process.env.AXE_PATH || null;           // chemin de axe.min.js (facultatif)
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + server.address().port + '/';

const ZIP = smallFeed(); let zipHits = 0, apiHits = 0, geoFail = false, lastModified = '2026-12-01T10:00:00';
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers: { 'access-control-allow-origin': '*' } });
const feat = (name, lon, lat, extra = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name, label: name + ' 82000 Montauban', postcode: '82000', city: 'Montauban', ...extra } });
async function mockNetwork(context) {
  await context.route(/data\.gouv\.fr\/api\/1\/datasets\/[^/]+\/$/, r => { apiHits++; json(r, { resources: [{ format: 'GTFS', title: 'GTFS TGM', url: 'https://static.data.gouv.fr/gtfs.zip', latest: 'https://www.data.gouv.fr/fr/datasets/r/abc', last_modified: lastModified, checksum: { value: 'x' } }, { format: 'GTFS-RT', title: 'Temps réel', url: 'https://example.org/rt.pb', last_modified: '2026-12-02T00:00:00' }] }); });
  await context.route(/(data\.gouv\.fr\/(fr|api\/1)\/datasets\/r\/|static\.data\.gouv\.fr\/gtfs\.zip)/, r => { zipHits++; r.fulfill({ status: 200, contentType: 'application/zip', body: ZIP, headers: { 'access-control-allow-origin': '*' } }); });
  await context.route(/data\.geopf\.fr\/geocodage\/search/, r => { const q = new URL(r.request().url()).searchParams.get('q') || ''; return geoFail ? json(r, {}, 503) : json(r, { features: /zzzz/.test(q) ? [] : [feat('12 Rue de la République', 1.3541, 44.0178), feat('Rue Léon Cladel', 1.3575, 44.0200)] }); });
  await context.route(/api-adresse\.data\.gouv\.fr\/search/, r => json(r, { features: [feat('3 Boulevard Midi-Pyrénées', 1.351, 44.016)] }));
  await context.route(/photon\.komoot\.io/, r => /zzzz/.test(r.request().url()) ? json(r, { features: [] }) : json(r, { features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1.3555, 44.0185] }, properties: { name: 'Musée Ingres Bourdelle', osm_key: 'tourism', city: 'Montauban', street: 'Rue de la République', housenumber: '19' } }] }));
  await context.route(/tiles\.openfreemap\.org\/styles\//, r => json(r, { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8e4dc' } }] }));
}

let failures = 0; const notes = [];
const ok = (cond, msg) => { if (!cond) { failures++; console.log('  ✗ ' + msg); } else console.log('  ✓ ' + msg); };
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(900); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };   // attend la fin des animations d'entrée
const browser = await chromium.launch();
// horloge fixée à un mercredi 12 h (la fixture ne roule pas le week-end) : le test ne dépend plus du jour où on le lance
const WED = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + ((3 - d.getDay() + 7) % 7 || 7)); return d; })();

const logs = [];
function watch(page, tag) { page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${tag}] ${m.type()}: ${m.text()}`); }); page.on('pageerror', e => logs.push(`[${tag}] PAGEERROR: ${e.message}`)); }
async function axeRun(page, label) {
  if (!AXE) return;
  await page.waitForTimeout(1200);      // laisse finir les animations d'entrée (sinon faux positifs de contraste)
  await page.addScriptTag({ path: AXE });
  const r = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] })).violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, help: v.help, ex: v.nodes.slice(0, 2).map(n => n.target.join(' ')) })));
  console.log(`  axe[${label}] : ${r.length} violation(s)`); r.forEach(v => console.log(`     - ${v.id} (${v.impact}) ×${v.n} ${v.help} → ${v.ex.join(' | ')}`)); notes.push(...r.map(v => `${label}: ${v.id}`));
}

// ======================= 1. mobile, clair =======================
console.log('\n▶ Chargement et itinéraire (mobile, thème clair)');
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'light', permissions: ['geolocation'], geolocation: { latitude: 44.0178, longitude: 1.3320 } }); await ctx.clock.install({ time: WED });
await mockNetwork(ctx);
const page = await ctx.newPage(); watch(page, 'mobile');
const t0 = Date.now(); await page.goto(BASE, { waitUntil: 'load' });
await page.waitForSelector('#go:not([disabled])', { timeout: 15000 });
console.log('  temps jusqu\'à « Rechercher » actif : ' + (Date.now() - t0) + ' ms (réseau simulé)');
ok(await page.textContent('#gotxt') === 'Rechercher', 'bouton prêt');
ok((await page.textContent('#dataline')).includes('arrêts'), 'état des horaires affiché : ' + (await page.textContent('#dataline')).trim());
ok(await page.evaluate(() => window.__mb.Eng.isWorker), 'calculs dans un Web Worker');
ok(zipHits === 1, 'horaires téléchargés une seule fois (' + zipHits + ')');
await shot(page, '01-accueil-clair');
await axeRun(page, 'accueil');

// saisie départ : arrêt + adresses
await page.fill('#from', 'saint');
await page.waitForSelector('#sug-from li.it');
let sugs = await page.$$eval('#sug-from li.it .lb b', els => els.map(e => e.textContent));
ok(sugs.some(s => s.includes('Saint-Étienne')), 'suggestion d\'arrêt « Saint-Étienne » : ' + sugs.join(' | '));
await page.waitForTimeout(500); sugs = await page.$$eval('#sug-from li.it .lb b', els => els.map(e => e.textContent));
ok(sugs.some(s => /République|Cladel/.test(s)), 'suggestions d\'adresses (Géoplateforme) : ' + sugs.join(' | '));
ok(await page.getAttribute('#from', 'aria-expanded') === 'true', 'combobox ouvert (ARIA)');
await shot(page, '02-suggestions');
ok(await page.$eval('#sug-from li.it.on b', e => e.textContent) === 'Saint-Étienne', 'premier résultat présélectionné');
await page.keyboard.press('Enter');
ok((await page.inputValue('#from')) === 'Saint-Étienne', 'départ choisi au clavier (Entrée) : ' + await page.inputValue('#from'));
await page.fill('#to', 'piscine'); await page.waitForSelector('#sug-to li.it'); await page.click('#sug-to li.it');
ok(await page.inputValue('#to') === 'Piscine', 'arrivée choisie à la souris');

// quand : fenêtre
await page.click('#whenbtn'); await page.waitForSelector('.sheet.open');
ok(await page.evaluate(() => document.querySelector('main').inert), 'fond inerte pendant la fenêtre (focus piégé)');
// premier jour ouvré à venir (la fixture ne roule pas le week-end)
const dayIdx = await page.evaluate(() => { for (let k = 1; k < 8; k++) { const wd = new Date(Date.now() + k * 864e5).getDay(); if (wd >= 1 && wd <= 5) return k + 1; } return 2; });
await page.click('.sheet .days .day:nth-child(' + dayIdx + ')');
await page.click('.sheet [data-q="07:30"]'); await page.waitForTimeout(700);
await shot(page, '03-quand');
const lbl = await page.textContent('#whenlabel'); ok(/07:30/.test(lbl) && !/Aujourd/.test(lbl), 'libellé « quand » mis à jour : ' + lbl.replace(/\s+/g, ' '));
await page.keyboard.press('Escape'); await page.waitForSelector('.sheet', { state: 'detached' });
ok(await page.evaluate(() => !document.querySelector('main').inert && document.activeElement.id === 'whenbtn'), 'fenêtre fermée (Échap), focus rendu au bouton');

await page.click('#go'); await page.waitForSelector('.trip', { timeout: 10000 });
const cards = await page.$$eval('.trip', els => els.map(e => ({ times: e.querySelector('.times').textContent, dur: e.querySelector('.dur').textContent, bar: e.querySelectorAll('.bar .rd').length })));
ok(cards.length >= 2, cards.length + ' trajets : ' + cards.map(c => c.times.replace(/\s+/g, '') + ' ' + c.dur).join(' | '));
ok(cards[0].times.startsWith('07:3') || cards[0].times.startsWith('07:4') || cards[0].times.startsWith('07:2'), 'premier départ cohérent avec 07:30 : ' + cards[0].times);
ok(cards[0].bar === 2, 'barre du trajet : 2 lignes (A puis B)');
await page.waitForTimeout(1300); await shot(page, '04-resultats');
ok(await page.getAttribute('.trip .thead', 'aria-expanded') === 'true', 'premier trajet déplié automatiquement');
ok((await page.$$('.trip .st.pt')).length >= 4 && (await page.$$('.trip .st.dash')).length >= 1, 'chronologie : arrêts + marche pointillée');
await axeRun(page, 'résultats');
await page.click('.trip [data-act=map]'); await page.waitForSelector('.trip .mapbox canvas', { timeout: 10000 }); await page.waitForTimeout(900);
ok(true, 'carte MapLibre auto-hébergée chargée'); await shot(page, '05-carte');
await page.click('.trip [data-act=map]'); ok(await page.$eval('.trip .mapbox', e => e.hidden), 'carte masquée au second clic');
await page.click('[data-act=later]'); await page.waitForTimeout(600);
ok((await page.$$('.trip')).length > cards.length, '« Départs suivants » ajoute des trajets (' + (await page.$$('.trip')).length + ')');

// inverser
await page.click('#swap'); ok(await page.inputValue('#from') === 'Piscine' && await page.inputValue('#to') === 'Saint-Étienne', 'inversion départ/arrivée : ' + await page.inputValue('#from') + ' → ' + await page.inputValue('#to'));
await page.click('#swap');

// arriver avant
await page.click('#mode [data-m=arrive]'); await page.click('#go'); await page.waitForTimeout(1200);
const arr = await page.$$eval('.trip .times', els => els.map(e => e.textContent.replace(/\s+/g, '')));
ok(arr.length >= 1 && arr.every(t => t.split('→')[1] <= '07:30' || t.includes('+')), '« Arriver avant 07:30 » : ' + arr.join(' | '));
await page.click('#mode [data-m=depart]');

// erreurs utilisateur
await page.fill('#from', 'zzzzqqqq'); await page.waitForTimeout(700); await page.keyboard.press('Escape'); await page.click('#go'); await page.waitForTimeout(1200);
ok((await page.textContent('#banner')).includes('Je ne trouve pas') || (await page.$$('.trip')).length === 0, 'départ introuvable : message clair');

// sombre
await page.click('#theme'); await page.waitForTimeout(400);
ok(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'bascule en thème sombre'); await shot(page, '06-sombre');
await page.click('#theme');

// ======================= 2. lignes =======================
console.log('\n▶ Lignes & horaires');
await page.click('#tab-lines'); await page.waitForSelector('.lcard');
const lines = await page.$$eval('.lcard', els => els.map(e => e.querySelector('.line').textContent));
ok(JSON.stringify(lines) === JSON.stringify(['A', 'B', 'C', '27']), 'lignes listées sans transport à la demande : ' + lines.join(','));
const inkC = await page.$eval('.lcard[data-r=C] .line', e => getComputedStyle(e).color);
ok(inkC === 'rgb(22, 19, 28)', 'ligne jaune : texte sombre pour rester lisible (' + inkC + ')');
await shot(page, '07-lignes'); await axeRun(page, 'lignes');
await page.fill('#lfilter', 'bress'); ok((await page.$$('.lcard')).length === 1, 'filtre « bress » -> ligne B');
await page.fill('#lfilter', '');
await page.click('.lcard[data-r=A]'); await page.waitForSelector('#tt table');
ok((await page.$$('#tt tr')).length === 12, 'tableau des horaires : 12 arrêts');
ok((await page.$$('#ldir button')).length === 2, '2 sens');
await page.click('#ldir button:nth-child(2)'); await page.waitForTimeout(300);
ok((await page.$eval('#tt tr:first-child th', e => e.textContent)) === 'Terminus Est', 'changement de sens');
await page.click('#ldays .day:nth-child(3)'); await page.waitForTimeout(500);
await shot(page, '08-fiche-ligne'); await axeRun(page, 'fiche ligne');
await page.click('#lmapbtn'); await page.waitForSelector('#lmap canvas', { timeout: 10000 }); await page.waitForTimeout(800); ok(true, 'tracé de la ligne sur la carte'); await shot(page, '09-trace-ligne');
await page.click('#lback'); await page.waitForSelector('#lines-home:not([hidden])'); ok(true, 'retour à la liste (historique)');

// ======================= 3. arrêts =======================
console.log('\n▶ Arrêts & prochains passages');
await page.click('#tab-stops'); await page.fill('#sfilter', 'gare'); await page.waitForSelector('.srow');
await shot(page, '10-arrets');
await page.click('.srow'); await page.waitForSelector('.dep');
const deps = await page.$$eval('.dep', els => els.length); ok(deps >= 3, deps + ' prochains passages affichés');
await shot(page, '11-passages'); await axeRun(page, 'passages');
await page.click('#sfav'); ok(await page.getAttribute('#sfav', 'aria-pressed') === 'true', 'favori ajouté');
await page.click('#sback'); await page.fill('#sfilter', ''); await page.waitForSelector('.srow');
ok((await page.textContent('#stoplist')).includes('Gare'), 'favori listé');
await page.click('#near'); await page.waitForSelector('.srow .dist', { timeout: 6000 }); await page.waitForTimeout(500);
ok(true, 'autour de moi (géolocalisation simulée)'); await shot(page, '12-autour');
await page.click('.srow'); await page.waitForSelector('.dep'); await page.click('#sfrom'); await page.waitForSelector('#v-route:not([hidden])');
ok(await page.evaluate(() => !document.querySelector('#v-route').hidden) && (await page.inputValue('#from')).length > 0, '« Partir d\'ici » remplit l\'itinéraire : ' + await page.inputValue('#from'));

// ======================= 4. hors ligne =======================
console.log('\n▶ Hors ligne, service worker, mises à jour');
await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller || true);
await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return !!r.active; });
await page.reload(); await page.waitForSelector('#go:not([disabled])');           // 2e visite : SW actif + horaires en cache
const hits2 = zipHits;
ok(hits2 === 1, 'rechargement : horaires lus depuis le cache, version identique -> aucun nouveau téléchargement (' + zipHits + ')');
await ctx.setOffline(true); await page.reload(); await page.waitForSelector('#go:not([disabled])', { timeout: 10000 });
ok(true, 'application complète hors ligne (coquille + horaires en cache)');
ok((await page.textContent('#dataline')).includes('Hors ligne'), 'indicateur hors ligne : ' + (await page.textContent('#dataline')).trim());
await page.fill('#from', 'saint'); await page.waitForTimeout(500); await page.click('#sug-from li.it'); await page.fill('#to', 'piscine'); await page.click('#sug-to li.it'); await page.click('#go'); await page.waitForSelector('.trip', { timeout: 8000 });
ok(true, 'itinéraire calculé hors ligne');
await ctx.setOffline(false);
// nouvelle version des horaires publiée -> mise à jour silencieuse
lastModified = '2026-12-05T10:00:00'; await page.reload(); await page.waitForSelector('#go:not([disabled])'); await page.waitForTimeout(1500);
ok(zipHits === 2, 'nouvelle version des horaires détectée et téléchargée (' + zipHits + ')');
// géocodeur principal en panne -> repli
geoFail = true; await page.fill('#from', ''); await page.fill('#from', 'rue de la'); await page.waitForTimeout(900);
sugs = await page.$$eval('#sug-from li.it .lb b', els => els.map(e => e.textContent)); ok(sugs.some(s => /Midi-Pyrénées/.test(s)), 'repli sur l\'ancienne API adresse : ' + sugs.join(' | ')); geoFail = false;

// ======================= 5. première visite : pas de rechargement parasite =======================
console.log('\n▶ Première visite (pas de rechargement automatique)');
const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR' }); await mockNetwork(ctx2); await ctx2.clock.install({ time: WED });
const p2 = await ctx2.newPage(); watch(p2, 'first'); let navs = 0; p2.on('framenavigated', f => { if (f === p2.mainFrame()) navs++; });
await p2.goto(BASE); await p2.waitForSelector('#go:not([disabled])'); await p2.waitForTimeout(2500);
ok(navs === 1, 'une seule navigation lors de la 1re visite (' + navs + ')');
await ctx2.close();

// ======================= 6. bureau + grand écran + sombre =======================
console.log('\n▶ Bureau, thème sombre automatique');
const ctx3 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR', colorScheme: 'dark' }); await mockNetwork(ctx3); await ctx3.clock.install({ time: WED });
const p3 = await ctx3.newPage(); watch(p3, 'desktop'); await p3.goto(BASE); await p3.waitForSelector('#go:not([disabled])');
ok(await p3.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'thème sombre suivi depuis le système');
await shot(p3, '13-bureau-sombre');
await p3.fill('#from', 'saint'); await p3.click('#sug-from li.it'); await p3.fill('#to', 'piscine'); await p3.click('#sug-to li.it'); await p3.click('#go'); await p3.waitForSelector('.trip'); await p3.waitForTimeout(1200); await shot(p3, '14-bureau-resultats');
ok(await p3.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'pas de défilement horizontal');
await ctx3.close();

// petit écran
const ctx4 = await browser.newContext({ viewport: { width: 320, height: 640 }, locale: 'fr-FR' }); await mockNetwork(ctx4); await ctx4.clock.install({ time: WED });
const p4 = await ctx4.newPage(); watch(p4, 'small'); await p4.goto(BASE); await p4.waitForSelector('#go:not([disabled])');
ok(await p4.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), '320 px : pas de défilement horizontal'); await shot(p4, '15-petit-ecran');
await ctx4.close();

// ======================= 7. fonctions : favoris, options, partage, suivi, accueil, réglages =======================
console.log('\n▶ Favoris, options, partage, suivi du trajet, autour de moi, réglages');
const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', permissions: ['geolocation', 'clipboard-read', 'clipboard-write'], geolocation: { latitude: 44.0178, longitude: 1.3541 } }); await mockNetwork(ctx5); await ctx5.clock.install({ time: WED });
const p5 = await ctx5.newPage(); watch(p5, 'features'); await p5.goto(BASE); await p5.waitForSelector('#go:not([disabled])');
const stop0 = await p5.evaluate(() => { const s = window.__mb.D.stops[0]; return { lat: s.lat, lon: s.lon, name: s.name }; });
await ctx5.setGeolocation({ latitude: stop0.lat, longitude: stop0.lon });
ok((await p5.$$('#tabs [role=tab]')).length === 4, '4 onglets (Itinéraire, Lignes, Arrêts, Infos)');
// accueil : autour de moi
await p5.click('#nearbtn'); await p5.waitForFunction(() => document.querySelector('#nearbtn').textContent === 'Actualiser', null, { timeout: 8000 });
const heroTxt = await p5.textContent('#heroline'); ok(!(await p5.$eval('#nearlist', e => e.hidden)) && heroTxt !== 'Autour de moi', 'autour de moi : ' + heroTxt + ' · ' + (await p5.$$('#nearlist .nr')).length + ' ligne(s)');
await p5.click('#herotog'); ok(await p5.$eval('#nearbox', e => e.classList.contains('min')) && await p5.getAttribute('#herotog', 'aria-expanded') === 'false', 'carte « autour de moi » réductible');
await p5.click('#herotog');
await shot(p5, '16-accueil-autour');
// favoris de lieux
await p5.fill('#to', 'piscine'); await p5.waitForSelector('#sug-to li.it'); await p5.click('#sug-to li.it');
await p5.click('.fv[data-k=home]'); await p5.waitForSelector('.fv[data-k=home]:not(.empty)');
ok(await p5.evaluate(() => JSON.parse(localStorage.getItem('mb_favs')).home.label) === 'Piscine', 'favori « Maison » enregistré');
await p5.fill('#to', ''); await p5.click('.fv[data-k=home]');
ok(await p5.inputValue('#to') === 'Piscine', 'touche « Maison » -> arrivée remplie');
await p5.waitForFunction(() => document.querySelector('#from').value === 'Ma position', null, { timeout: 8000 }); ok(true, 'départ = position (géolocalisation)');
await shot(p5, '17-favoris');
await p5.click('.fv[data-k=edit]'); ok(!!(await p5.$('.fv .x')), 'mode modification : croix de suppression'); await p5.click('.fv[data-k=edit]');
// recherche + options
await p5.evaluate(() => { const n = new Date(); window.__mb.when.dt = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 6, 0); });
await p5.click('#go'); await p5.waitForSelector('.trip', { timeout: 10000 });
const nAll = (await p5.$$('.trip')).length; ok(nAll >= 1, nAll + ' trajet(s) depuis la position');
if (nAll > 1) { await p5.click('#opts [data-sort=fast]'); ok(await p5.getAttribute('#opts [data-sort=fast]', 'aria-pressed') === 'true', 'option « Plus rapide » active'); }
await p5.click('#opts [data-direct]'); const nDirect = (await p5.$$('.trip')).length; ok(await p5.getAttribute('#opts [data-direct]', 'aria-pressed') === 'true' && nDirect <= nAll, 'option « Direct seulement » : ' + nDirect + ' trajet(s)');
await p5.click('#opts [data-direct]'); await p5.click('#opts [data-sort=time]');
await shot(p5, '18-options');
// partage
await p5.click('.trip >> nth=0 >> .thead'); await p5.click('.trip >> nth=0 >> [data-act=share]'); await p5.waitForSelector('.toast');
const clip = await p5.evaluate(() => navigator.clipboard.readText()); const link = (clip.match(/https?:\/\/\S+#t=\S+/) || [])[0];
ok(!!link, 'lien de partage copié : ' + (link || '').slice(0, 60) + '…');
const p6 = await ctx5.newPage(); watch(p6, 'shared'); await p6.goto(link); await p6.waitForSelector('.trip', { timeout: 12000 });
ok(await p6.inputValue('#to') === 'Piscine' && (await p6.evaluate(() => location.hash)) === '#itineraire', 'lien partagé : champs remplis, recherche lancée, adresse nettoyée');
await p6.close();
// raccourci #go=home
const p7 = await ctx5.newPage(); watch(p7, 'shortcut'); await p7.goto(BASE + '#go=home'); await p7.waitForSelector('.trip', { timeout: 12000 });
ok(await p7.inputValue('#to') === 'Piscine', 'raccourci « Maison » (#go=home) : trajet lancé'); await p7.close();
// alarme avant le bus
await p5.click('.trip >> nth=0 >> [data-act=alarm]'); await p5.waitForSelector('.sheet.open #alt');
const alT0 = await p5.textContent('#alt'), busT = await p5.evaluate(() => document.querySelector('.alinfo b').textContent);
const toM = x => +x.slice(0, 2) * 60 + +x.slice(3, 5);
ok(toM(busT) - toM(alT0) === 5, 'alarme : 5 min avant le bus par défaut (' + alT0 + ' pour ' + busT + ')');
await p5.click('#almin [data-m="15"]');
ok(toM(busT) - toM(await p5.textContent('#alt')) === 15 && await p5.getAttribute('#almin [data-m="15"]', 'aria-pressed') === 'true', 'alarme : puce « 15 min avant »');
await p5.waitForTimeout(800); await p5.evaluate(() => { const w = document.querySelector('#al-m'); w.scrollTo({ top: 44 * 7 }); });
await p5.waitForFunction(() => document.querySelector('#alt').textContent.endsWith('07'), null, { timeout: 4000 }).catch(() => {});
ok((await p5.textContent('#alt')).endsWith(':07'), 'alarme : heure choisie à la molette (' + await p5.textContent('#alt') + ')');
await shot(p5, '18-alarme');
await p5.click('#al-cal');
ok(await p5.evaluate(() => true), 'alarme : bouton agenda sans erreur');
await p5.keyboard.press('Escape'); await p5.waitForSelector('.sheet', { state: 'detached' });
// suivi
await p5.click('.trip >> nth=0 >> [data-act=follow]'); await p5.waitForSelector('#follow:not([hidden])');
ok((await p5.textContent('#ftitle')).length > 3 && await p5.evaluate(() => document.querySelector('main').inert), 'suivi : étape « ' + await p5.textContent('#ftitle') + ' », fond inerte');
await shot(p5, '19-suivi');
if (AXE) await axeRun(p5, 'suivi');
await p5.keyboard.press('Escape'); await p5.waitForSelector('#follow', { state: 'hidden' });
ok(await p5.evaluate(() => !document.querySelector('main').inert), 'suivi arrêté (Échap), fond de nouveau actif');
// infos et réglages
await p5.click('#tab-info'); await p5.waitForSelector('#v-info:not([hidden])');
ok((await p5.textContent('#verlbl')).startsWith('Version '), 'version affichée : ' + await p5.textContent('#verlbl'));
await p5.click('[data-th=dark]'); ok(await p5.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'thème sombre choisi');
await p5.click('[data-acc=blue]'); ok(await p5.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()) === '#2563eb', 'couleur bleue appliquée');
await shot(p5, '20-infos-sombre-bleu'); await axeRun(p5, 'infos sombre bleu');
await p5.click('[data-th=light]'); await p5.click('[data-acc=orange]'); await axeRun(p5, 'infos clair orange'); await shot(p5, '21-infos-clair-orange');
await p5.reload(); await p5.waitForSelector('#go:not([disabled])', { state: 'attached' });
ok(await p5.evaluate(() => document.documentElement.dataset.theme) === 'light' && await p5.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim()) === '#c2410c', 'thème et couleur mémorisés après rechargement');
await p5.click('#tab-info'); await p5.click('#updbtn'); await p5.waitForFunction(() => /jour|Rechargement|Installation/.test(document.querySelector('#updbtn').textContent), null, { timeout: 15000 }); ok(true, 'bouton « Mettre à jour » : ' + await p5.textContent('#updbtn'));
ok((await p5.$$('.legal details')).length === 5, 'rubriques légales présentes (sources, marques, données, conditions, mentions)');
// lignes favorites
console.log('\n▶ Lignes favorites');
ok(await p5.$eval('#mylines', e => !e.hidden) && /Ajoute tes lignes/.test(await p5.textContent('#mlrow')), 'accueil : invitation à ajouter des lignes');
await p5.click('#tab-lines'); await p5.waitForSelector('.lcard');
await p5.click('#linelist [data-star]'); await p5.waitForTimeout(200);
const fl = await p5.evaluate(() => JSON.parse(localStorage.getItem('mb_favlines') || '[]'));
ok(fl.length === 1 && (await p5.getAttribute('#linelist [data-star]', 'aria-pressed')) === 'true', 'étoile d\'une ligne -> enregistrée (' + (fl[0] && fl[0].short) + ')');
await p5.click('#linelist .lcard'); await p5.waitForSelector('#line-detail:not([hidden])');
ok(await p5.getAttribute('#lfav', 'aria-pressed') === 'true', 'fiche de la ligne : étoile déjà allumée');
{ await p5.waitForSelector('#tt table'); const bx = await p5.locator('#tt').boundingBox(); await p5.mouse.move(bx.x + bx.width / 2, Math.min(bx.y + 60, 400)); await p5.evaluate(() => window.scrollTo(0, 0)); await p5.mouse.wheel(0, 400); await p5.waitForTimeout(400);
  ok(await p5.evaluate(() => window.scrollY) > 100, 'tableau des horaires : la page défile quand on glisse dessus'); }
await p5.click('#lfav'); ok(await p5.getAttribute('#lfav', 'aria-pressed') === 'false' && (await p5.evaluate(() => JSON.parse(localStorage.getItem('mb_favlines')))).length === 0, 'étoile de la fiche : retire le favori');
await p5.click('#lfav');
await p5.click('#lback'); await p5.click('#tab-route'); await p5.waitForSelector('#mlrow .ml:not(.add)');
await p5.waitForFunction(() => /dans|maintenant|Pas de passage/i.test(document.querySelector('#mlrow').textContent), null, { timeout: 8000 });
ok(true, 'accueil : « Mes lignes » -> ' + (await p5.textContent('#mlrow')).replace(/\s+/g, ' ').slice(0, 80));
if (SHOTS) { await p5.evaluate(() => document.querySelector('#mylines').scrollIntoView({ block: 'center' })); await p5.waitForTimeout(1200); await p5.screenshot({ path: path.join(SHOTS, 'mes-lignes.png') }); }
await p5.click('#mlrow .ml'); await p5.waitForSelector('#line-detail:not([hidden])'); ok(true, 'carte « Mes lignes » -> ouvre la fiche de la ligne');
// passage d'un arrêt -> ligne complète
await p5.click('#tab-stops'); await p5.waitForSelector('#stoplist button, #stoplist .sitem, #stoplist [data-k]', { timeout: 5000 }).catch(() => {});
await p5.evaluate(() => { location.hash = '#arrets/' + encodeURIComponent(window.__mb.D.groups[0].key); });
await p5.waitForSelector('#sdeps button.dep', { timeout: 8000 });
const depTxt = (await p5.textContent('#sdeps button.dep')).replace(/\s+/g, ' ').slice(0, 50);
await p5.click('#sdeps button.dep'); await p5.waitForSelector('#line-detail:not([hidden]) #tt table'); await p5.waitForTimeout(500);
ok(await p5.$('#tt tr.here') !== null && await p5.$('#tt td.me') !== null, 'passage touché (' + depTxt + ') -> ligne complète, arrêt et horaire surlignés'); await shot(p5, 'passage-ligne');
await p5.goto(BASE); await p5.waitForSelector('#go:not([disabled])'); ok((await p5.$$('#mlrow .ml:not(.add)')).length === 1, 'favori de ligne mémorisé après rechargement');
await ctx5.close();

console.log('\n▶ Console du navigateur');
const real = logs.filter(l => !/Failed to load resource.*(503|404)/.test(l) && !/tiles|favicon|GL Driver Message/.test(l));   // « GL Driver » : bruit du rendu WebGL logiciel de Chromium headless
real.forEach(l => console.log('  ' + l)); ok(real.length === 0, real.length ? real.length + ' message(s) d\'erreur/avertissement' : 'aucune erreur ni avertissement dans la console');
await browser.close(); server.close();
console.log('\n' + (failures ? '✗ ' + failures + ' échec(s)' : '✓ tout est vert'));
process.exit(failures ? 1 : 0);
