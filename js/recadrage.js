// Recadrer et redresser une photo avant de l'enregistrer (Louis, 2026-12-20).
// Écran plein : la photo tournée (quarts de tour + redressement fin de -45° à +45°), un cadre à déplacer et
// à redimensionner par ses coins et ses bords ; le cadre reste toujours dans la photo (pas de coins vides).
// recadrerPhoto(source, { cote, qualite }) → data: URL JPEG (plus grand côté `cote`), ou null si annulé.

const RECADRAGE_TRAVAIL = 2560; // plus grand côté de l'image de travail (mémoire des téléphones)

/** Charge un File, un Blob ou une data: URL en image (orientation EXIF appliquée par le navigateur). */
function chargerImage(source) {
  return new Promise((ok, ko) => {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    const img = new Image();
    img.onload = () => { if (typeof source !== 'string') URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { if (typeof source !== 'string') URL.revokeObjectURL(url); ko(new Error('Image illisible par ce navigateur')); };
    img.src = url;
  });
}

/** Image de travail réduite à RECADRAGE_TRAVAIL px (canvas). */
function imageDeTravail(img) {
  const r = Math.min(1, RECADRAGE_TRAVAIL / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * r));
  c.height = Math.max(1, Math.round(img.naturalHeight * r));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------- Géométrie (pure, testée) ----------

/** Boîte englobante de l'image W×H tournée de `deg` degrés. */
export function boiteTournee(W, H, deg) {
  const a = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(a)); const s = Math.abs(Math.sin(a));
  return { w: W * c + H * s, h: W * s + H * c };
}

/** Le point (x, y) de la boîte englobante est-il dans l'image tournée ? */
export function dansImage(x, y, W, H, deg, marge = 0.5) {
  const a = (deg * Math.PI) / 180;
  const b = boiteTournee(W, H, deg);
  const dx = x - b.w / 2; const dy = y - b.h / 2;
  const u = dx * Math.cos(a) + dy * Math.sin(a);
  const v = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(u) <= W / 2 + marge && Math.abs(v) <= H / 2 + marge;
}

/** Le cadre { x, y, w, h } est-il entièrement dans l'image tournée ? */
export const cadreDansImage = (r, W, H, deg) => [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]
  .every(([x, y]) => dansImage(x, y, W, H, deg));

/** Plus grand cadre centré, aux proportions de la photo (après quarts de tour), qui tient dans l'image tournée. */
export function cadreMax(W, H, deg) {
  const b = boiteTournee(W, H, deg);
  const quart = Math.round(deg / 90 - 1e-9); // ±45° reste dans le quart de tour en cours
  const fin = ((deg - quart * 90) * Math.PI) / 180;
  const [w0, h0] = quart % 2 ? [H, W] : [W, H];
  const c = Math.abs(Math.cos(fin)); const s = Math.abs(Math.sin(fin));
  const k = Math.min(w0 / (w0 * c + h0 * s), h0 / (w0 * s + h0 * c));
  const w = w0 * k; const h = h0 * k;
  return { x: (b.w - w) / 2, y: (b.h - h) / 2, w, h };
}

/** Ramène le cadre dans l'image tournée : intersection avec le cadre maximal, ou cadre maximal s'il ne tient pas. */
export function ajusterCadre(r, W, H, deg) {
  if (r && cadreDansImage(r, W, H, deg)) return r;
  const m = cadreMax(W, H, deg);
  if (!r) return m;
  const x = Math.max(r.x, m.x); const y = Math.max(r.y, m.y);
  const w = Math.min(r.x + r.w, m.x + m.w) - x; const h = Math.min(r.y + r.h, m.y + m.h) - y;
  return w > m.w * 0.15 && h > m.h * 0.15 ? { x, y, w, h } : m;
}

// ---------- Écran ----------

export async function recadrerPhoto(source, { cote = 1280, qualite = 0.72, titre = 'Recadrer la photo' } = {}) {
  const img = imageDeTravail(await chargerImage(source));
  const W = img.width; const H = img.height;
  let quart = 0; let fin = 0; // angle = quart × 90 + fin
  const angle = () => quart * 90 + fin;
  let cadre = cadreMax(W, H, 0);
  let grille = false; // grille serrée pendant le redressement

  const ecran = document.createElement('div');
  ecran.className = 'recadrage';
  ecran.setAttribute('role', 'dialog');
  ecran.setAttribute('aria-modal', 'true');
  ecran.setAttribute('aria-label', titre);
  ecran.innerHTML = `
    <div class="recadrage-haut"><button type="button" class="bouton" data-r="annuler">Annuler</button>
      <strong>${titre}</strong><button type="button" class="bouton principal" data-r="valider">Valider</button></div>
    <div class="recadrage-scene"><canvas aria-label="Photo : faites glisser le cadre ou ses coins pour recadrer"></canvas></div>
    <div class="recadrage-bas">
      <label class="recadrage-redresser">Redresser <output>0°</output>
        <input type="range" min="-45" max="45" step="0.5" value="0" data-r="fin" aria-label="Redresser la photo, en degrés"></label>
      <div class="actions">
        <button type="button" class="bouton" data-r="gauche" aria-label="Tourner d'un quart de tour vers la gauche">↺ 90°</button>
        <button type="button" class="bouton" data-r="droite" aria-label="Tourner d'un quart de tour vers la droite">↻ 90°</button>
        <button type="button" class="bouton" data-r="carre">Carré</button>
        <button type="button" class="bouton" data-r="raz">Réinitialiser</button>
      </div>
    </div>`;
  document.body.appendChild(ecran);
  document.body.classList.add('sans-defilement');
  const scene = ecran.querySelector('.recadrage-scene');
  const toile = ecran.querySelector('canvas');
  const ctx = toile.getContext('2d');
  const curseur = ecran.querySelector('[data-r="fin"]');
  const sortie = ecran.querySelector('output');

  // Passage boîte englobante ↔ toile (pixels CSS).
  let vue = { k: 1, ox: 0, oy: 0 };
  function dessiner() {
    const dpr = window.devicePixelRatio || 1;
    const L = scene.clientWidth; const Hs = scene.clientHeight;
    if (toile.width !== Math.round(L * dpr) || toile.height !== Math.round(Hs * dpr)) {
      toile.width = Math.round(L * dpr); toile.height = Math.round(Hs * dpr);
      toile.style.width = `${L}px`; toile.style.height = `${Hs}px`;
    }
    const b = boiteTournee(W, H, angle());
    const marge = 24;
    const k = Math.min((L - 2 * marge) / b.w, (Hs - 2 * marge) / b.h);
    vue = { k, ox: (L - b.w * k) / 2, oy: (Hs - b.h * k) / 2 };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, L, Hs);
    ctx.save();
    ctx.translate(vue.ox + (b.w * k) / 2, vue.oy + (b.h * k) / 2);
    ctx.rotate((angle() * Math.PI) / 180);
    ctx.scale(k, k);
    ctx.drawImage(img, -W / 2, -H / 2);
    ctx.restore();
    // Voile hors du cadre.
    const x = vue.ox + cadre.x * k; const y = vue.oy + cadre.y * k; const w = cadre.w * k; const h = cadre.h * k;
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath(); ctx.rect(0, 0, L, Hs); ctx.rect(x, y, w, h); ctx.fill('evenodd');
    // Grille : tiers, ou serrée pendant le redressement pour aligner les bords.
    const n = grille ? 8 : 3;
    ctx.strokeStyle = grille ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.4)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      ctx.moveTo(x + (w * i) / n, y); ctx.lineTo(x + (w * i) / n, y + h);
      ctx.moveTo(x, y + (h * i) / n); ctx.lineTo(x + w, y + (h * i) / n);
    }
    ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
    // Coins épais.
    ctx.lineWidth = 5; const c = Math.min(22, w / 3, h / 3);
    ctx.beginPath();
    [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]].forEach(([px, py, sx, sy]) => {
      ctx.moveTo(px, py + sy * c); ctx.lineTo(px, py); ctx.lineTo(px + sx * c, py);
    });
    ctx.stroke();
    sortie.textContent = `${fin > 0 ? '+' : ''}${fin.toLocaleString('fr-FR')}°`;
  }

  function changerAngle() {
    cadre = ajusterCadre(cadre, W, H, angle());
    dessiner();
  }

  // Glisser : prise = 'deplacer' ou combinaison de bords 'g', 'd', 'h', 'b'.
  let prise = null;
  const versBoite = (ev) => {
    const r = toile.getBoundingClientRect();
    return { x: (ev.clientX - r.left - vue.ox) / vue.k, y: (ev.clientY - r.top - vue.oy) / vue.k };
  };
  function quellePrise(p) {
    const t = 26 / vue.k; // zone de prise de 26 px autour des bords
    const { x, y, w, h } = cadre;
    if (p.x < x - t || p.x > x + w + t || p.y < y - t || p.y > y + h + t) return null;
    let bords = '';
    if (Math.abs(p.x - x) <= t) bords += 'g'; else if (Math.abs(p.x - (x + w)) <= t) bords += 'd';
    if (Math.abs(p.y - y) <= t) bords += 'h'; else if (Math.abs(p.y - (y + h)) <= t) bords += 'b';
    if (bords) return bords;
    return p.x > x && p.x < x + w && p.y > y && p.y < y + h ? 'deplacer' : null;
  }
  function essayer(r) { if (cadreDansImage(r, W, H, angle())) { cadre = r; return true; } return false; }
  function glisser(p) {
    const { depart, cadre0 } = prise;
    const dx = p.x - depart.x; const dy = p.y - depart.y;
    const mini = Math.min(W, H) * 0.08;
    if (prise.type === 'deplacer') {
      // Essai complet, puis axe par axe, puis par petits pas : le cadre glisse le long du bord.
      if (essayer({ ...cadre0, x: cadre0.x + dx, y: cadre0.y + dy })) return;
      const avant = cadre;
      if (!essayer({ ...avant, x: cadre0.x + dx })) essayer({ ...avant, x: avant.x + Math.sign(dx - (avant.x - cadre0.x)) * Math.min(Math.abs(dx - (avant.x - cadre0.x)), 4 / vue.k) });
      if (!essayer({ ...cadre, y: cadre0.y + dy })) essayer({ ...cadre, y: cadre.y + Math.sign(dy - (cadre.y - cadre0.y)) * Math.min(Math.abs(dy - (cadre.y - cadre0.y)), 4 / vue.k) });
      return;
    }
    let { x, y, w, h } = cadre0;
    if (prise.type.includes('g')) { const nx = Math.min(x + w - mini, x + dx); w += x - nx; x = nx; }
    if (prise.type.includes('d')) w = Math.max(mini, w + dx);
    if (prise.type.includes('h')) { const ny = Math.min(y + h - mini, y + dy); h += y - ny; y = ny; }
    if (prise.type.includes('b')) h = Math.max(mini, h + dy);
    if (essayer({ x, y, w, h })) return;
    // Hors de l'image : on cherche la plus grande avancée possible (dichotomie).
    let bas = 0; let haut = 1;
    for (let i = 0; i < 12; i++) {
      const m = (bas + haut) / 2;
      const r = { x: cadre0.x + (x - cadre0.x) * m, y: cadre0.y + (y - cadre0.y) * m, w: cadre0.w + (w - cadre0.w) * m, h: cadre0.h + (h - cadre0.h) * m };
      if (cadreDansImage(r, W, H, angle())) { bas = m; cadre = r; } else haut = m;
    }
  }
  toile.addEventListener('pointerdown', (ev) => {
    const p = versBoite(ev); const type = quellePrise(p);
    if (!type) return;
    ev.preventDefault();
    toile.setPointerCapture(ev.pointerId);
    prise = { type, depart: p, cadre0: { ...cadre }, id: ev.pointerId };
  });
  toile.addEventListener('pointermove', (ev) => {
    if (prise && ev.pointerId === prise.id) { glisser(versBoite(ev)); dessiner(); return; }
    const t = quellePrise(versBoite(ev));
    toile.style.cursor = !t ? 'default' : t === 'deplacer' ? 'move'
      : ({ g: 'ew-resize', d: 'ew-resize', h: 'ns-resize', b: 'ns-resize', gh: 'nwse-resize', db: 'nwse-resize', dh: 'nesw-resize', gb: 'nesw-resize' })[t];
  });
  const lacher = (ev) => { if (prise && ev.pointerId === prise.id) prise = null; };
  toile.addEventListener('pointerup', lacher);
  toile.addEventListener('pointercancel', lacher);

  curseur.addEventListener('input', () => { fin = Number(curseur.value); grille = true; changerAngle(); });
  curseur.addEventListener('change', () => { grille = false; dessiner(); });

  const redessiner = () => dessiner();
  window.addEventListener('resize', redessiner);

  function rendu() {
    const r = Math.min(1, cote / Math.max(cadre.w, cadre.h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(cadre.w * r)); c.height = Math.max(1, Math.round(cadre.h * r));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    const b = boiteTournee(W, H, angle());
    g.scale(r, r);
    g.translate(-cadre.x + b.w / 2, -cadre.y + b.h / 2);
    g.rotate((angle() * Math.PI) / 180);
    g.drawImage(img, -W / 2, -H / 2);
    return c.toDataURL('image/jpeg', qualite);
  }

  return new Promise((ok) => {
    function fermer(resultat) {
      window.removeEventListener('resize', redessiner);
      document.removeEventListener('keydown', clavier);
      ecran.remove();
      if (!document.querySelector('.recadrage, .bibliotheque')) document.body.classList.remove('sans-defilement');
      ok(resultat);
    }
    function clavier(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); fermer(null); } }
    document.addEventListener('keydown', clavier);
    ecran.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-r]');
      if (!b || b.tagName === 'INPUT') return;
      const r = b.dataset.r;
      if (r === 'annuler') fermer(null);
      else if (r === 'valider') fermer(rendu());
      else if (r === 'gauche' || r === 'droite') { quart = (quart + (r === 'droite' ? 1 : 3)) % 4; cadre = cadreMax(W, H, angle()); changerAngle(); }
      else if (r === 'carre') {
        const m = cadreMax(W, H, angle()); const cote2 = Math.min(m.w, m.h);
        cadre = { x: m.x + (m.w - cote2) / 2, y: m.y + (m.h - cote2) / 2, w: cote2, h: cote2 }; dessiner();
      } else if (r === 'raz') { quart = 0; fin = 0; curseur.value = '0'; cadre = cadreMax(W, H, 0); dessiner(); }
    });
    requestAnimationFrame(dessiner);
    ecran.querySelector('[data-r="valider"]').focus();
  });
}
