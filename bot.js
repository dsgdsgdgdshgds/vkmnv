// SUMO ARENASI — CANLI (YouTube sohbetiyle oynanan, lav üstünde küçülen platformda itiş kakış)
// Sohbete bir şey yazan her izleyici adı ve profil resmiyle bir karakter olarak arenaya düşer. Karakterler kendi kendine birbirine hücum eder.
// Katılmış izleyicinin HER mesajı karakterine güçlü bir hücum yaptırır (en yakın rakibe atılır). "bomba": etrafındakileri savurur, "dev": 8 sn büyür.
// Platform tur boyunca küçülür; lava düşen elenir. Son kalan kazanır → kutlama → 8 sn sonra yeni tur. Gecikmeye dayanıklı: zamanlama gerektiren bir şey yok.
// Ortam değişkenleri: PORT, DATA_DIR, ADMIN_SIFRE (/yonetim), YT_VIDEO_ID veya YT_KANAL_ID, YT_API_KEY (isteğe bağlı), OYUN_ADI, BOT_SAYI (varsayılan 8), UNITY_GAME_ID
require('dotenv').config();
const express = require('express'), http = require('http'), path = require('path'), fs = require('fs'), crypto = require('crypto');
const { Server } = require('socket.io');
const OYUN_ADI = process.env.OYUN_ADI || 'Sumo Arenası Canlı';
const app = express(), sunucu = http.createServer(app), io = new Server(sunucu, { cors: { origin: '*' } });
const DATA = process.env.DATA_DIR || path.join(__dirname, 'veri'); try { fs.mkdirSync(DATA, { recursive: true }); } catch (e) {}
const ADMIN = process.env.ADMIN_SIFRE || '';
const oku = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return v; } };
const yaz = (f, v) => { try { fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); } catch (e) {} };
const AYAR_DOSYA = path.join(DATA, 'ayar.json'), SKOR_DOSYA = path.join(DATA, 'sumo_skor.json');
const AYAR = Object.assign({ video: ytAyikla(process.env.YT_VIDEO_ID).video, kanal: process.env.YT_KANAL_ID || '' }, oku(AYAR_DOSYA, {}));
let SKOR = oku(SKOR_DOSYA, {}); setInterval(() => yaz(SKOR_DOSYA, SKOR), 30e3);   // id → { ad, pp, kazan, itme }

// ── arena ──
const A = { R0: 17, RMIN: 3.2, KUCULME: 70e3, TUR_MAX: 100e3, ARA: 9e3, BOT: +process.env.BOT_SAYI || 8, MAX: 80, DT: 0.05, GIRIS_SON: 15e3 };
const G = { faz: 'tur', tur: 0, basla: 0, bitis: 0, r: A.R0, k: new Map(), akis: [], kazanan: null, olay: null, olaySon: 0, ruzgar: [0, 0], buz: 0 };
let sonNo = 0;
const RENK = ['#ff5a5f', '#ffb400', '#00a699', '#7b61ff', '#ff7ac6', '#34c759', '#ff8a00', '#00b4d8', '#e63946', '#f4d35e', '#6a4c93', '#43aa8b', '#f72585', '#4cc9f0', '#90be6d', '#ff006e'];
const BOT_AD = ['Fasulye', 'Pofuduk', 'Zıpzıp', 'Tombik', 'Lokum', 'Boncuk', 'Pamuk', 'Şimşek', 'Turşu', 'Kaju', 'Mantı', 'Simit', 'Pişi', 'Fındık', 'Börek', 'Badem'];
const temiz = (s, n) => String(s || '').replace(/[<>&"'`\u0000-\u001f]/g, '').trim().slice(0, n);
const rnd = (a, b) => a + Math.random() * (b - a);
const renkAl = (id) => RENK[crypto.createHash('md5').update(id).digest()[0] % RENK.length];
function akis(m) { G.akis.push(m); if (G.akis.length > 12) G.akis.shift(); io.emit('akis', m); }
function bilgi(c) { return { n: c.no, id: c.id, ad: c.ad, pp: c.pp, r: c.renk, bot: !!c.bot }; }

function karakter(id, ad, pp, bot) {   // arenaya gökten düşer
  const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * G.r * 0.7;
  const c = { no: ++sonNo, id, ad, pp: pp || '', bot, renk: renkAl(id), x: Math.cos(a) * d, z: Math.sin(a) * d, y: 14, vx: 0, vz: 0, vy: 0, olu: 0, dus: 0, son: null, sonT: 0, cd: rnd(1, 3), guc: 0, dev: 0, devSon: 0, bombaSon: 0, itme: 0, seri: [], hareket: rnd(0, 6), botDevT: Date.now() + rnd(15e3, 40e3) };
  G.k.set(id, c); io.emit('gir', bilgi(c)); return c;
}
function botlariDoldur() {
  let gercek = 0, bot = 0; for (const c of G.k.values()) { if (c.olu) continue; if (c.bot) bot++; else gercek++; }
  const hedef = Math.max(0, A.BOT - gercek * 2); let i = 0;   // her gerçek izleyici 2 botun yerini alır
  while (bot < hedef && G.faz === 'tur' && Date.now() - G.basla < A.GIRIS_SON) { const ad = BOT_AD[(sonNo + i++) % BOT_AD.length]; karakter('bot:' + sonNo + ':' + ad, ad, '', true); bot++; }
}

// ── sohbet ──
const BOMBA_RE = /^\s*!?\s*(bomba|bomb|patla|boom)\b/i, DEV_RE = /^\s*!?\s*(dev|giant|büyü|buyu)\b/i, KATIL_RE = /^\s*!?\s*(katıl|katil|join|oyna|play)\b/i;
const BEKLEYEN = new Map();   // tur arasında yazanlar → yeni tur başında girer
function sohbet({ id, ad, pp, mesaj }) {
  mesaj = temiz(mesaj, 140); ad = temiz(ad, 24).replace(/^@+/, '') || 'izleyici'; if (!id || !mesaj) return;
  const s = SKOR[id] || (SKOR[id] = { ad, pp: pp || '', kazan: 0, itme: 0 }); s.ad = ad; if (pp) s.pp = pp;
  let c = G.k.get(id);
  if (!c) {
    if (G.faz === 'tur' && G.bitis - Date.now() > A.GIRIS_SON && Date.now() - G.basla < A.TUR_MAX - A.GIRIS_SON) { c = karakter(id, ad, pp, false); akis({ t: 'j', m: `@${ad} arenaya düştü!` }); botAzalt(); }
    else { if (!BEKLEYEN.has(id)) { BEKLEYEN.set(id, { id, ad, pp }); akis({ t: 'j', m: `@${ad} sonraki tura hazır` }); } return; }
    if (!KATIL_RE.test(mesaj)) setTimeout(() => io.emit('balon', { n: c.no, m: mesaj.slice(0, 80) }), 200);
    return;
  }
  if (c.olu) { if (!BEKLEYEN.has(id)) BEKLEYEN.set(id, { id, ad, pp }); return; }
  const simdi = Date.now(); c.sonMesaj = simdi;
  if (!KATIL_RE.test(mesaj) && !BOMBA_RE.test(mesaj) && !DEV_RE.test(mesaj)) io.emit('balon', { n: c.no, m: mesaj.slice(0, 80) });
  if (BOMBA_RE.test(mesaj) && simdi - c.bombaSon > 25e3 && c.y <= 0.01) { c.bombaSon = simdi; bomba(c.x, c.z, c, 6.5, 17); akis({ t: 'd', m: `@${c.ad} BOMBA patlattı!` }); return; }
  if (DEV_RE.test(mesaj) && simdi - c.devSon > 40e3) { c.devSon = simdi; c.dev = simdi + 8000; io.emit('dev', { n: c.no, ad: c.ad }); akis({ t: 'd', m: `@${c.ad} DEV oldu!` }); return; }
  hucum(c, 1.55); c.guc = simdi + 1500; io.emit('guc', c.no);   // her mesaj: güçlü hücum
}
function botAzalt() { let bot = 0, gercek = 0; for (const c of G.k.values()) if (!c.olu) { if (c.bot) bot++; else gercek++; } let fazla = bot - Math.max(0, A.BOT - gercek * 2); for (const c of [...G.k.values()]) { if (fazla <= 0) break; if (c.bot && !c.olu && !c.dus) { c.olu = Date.now(); G.k.delete(c.id); io.emit('cik', c.no); fazla--; } } }   // her gerçek izleyici katılınca 2 bot çıkar

// ── fizik ──
const yaricap = (c) => (c.dev > Date.now() ? 1.9 : 0.85), kutle = (c) => (c.dev > Date.now() ? 6 : 1);
function enYakin(c) { let h = null, hd = 1e9; for (const b of G.k.values()) { if (b === c || b.olu || b.dus) continue; const d = (b.x - c.x) ** 2 + (b.z - c.z) ** 2; if (d < hd) { hd = d; h = b; } } return h; }
function hucum(c, guc = 1) {
  if (c.olu || c.dus || c.y > 0.01) return; const h = enYakin(c); let dx, dz;
  if (h) { dx = h.x - c.x; dz = h.z - c.z; } else { dx = -c.x; dz = -c.z; }
  const d = Math.hypot(dx, dz) || 1; const v = 8 * guc; c.vx = (dx / d) * v; c.vz = (dz / d) * v; c.cd = rnd(2.6, 5); io.emit('hucum', { n: c.no, g: guc > 1 ? 1 : 0 });
}
function bomba(x, z, kim, r, guc) {
  io.emit('bomba', { x: Math.round(x * 10), z: Math.round(z * 10), r });
  for (const b of G.k.values()) { if (b === kim || b.olu || b.dus) continue; const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz); if (d > r) continue; const k = (1 - d / r) * guc / kutle(b); b.vx += (dx / (d || 1)) * k; b.vz += (dz / (d || 1)) * k; b.vy = 4 * (1 - d / r); b.y = Math.max(b.y, 0.01); if (kim) { b.son = kim; b.sonT = Date.now(); } }
}
function adim() {
  const dt = A.DT, simdi = Date.now(), L = [...G.k.values()].filter((c) => !c.olu);
  // platform küçülür
  if (G.faz === 'tur') { const k = Math.min(1, Math.max(0, (simdi - G.basla - 8000) / A.KUCULME)); G.r = A.R0 - (A.R0 - A.RMIN) * (k * k * 0.4 + k * 0.6); }
  const surt = G.buz > simdi ? 0.995 : 0.94;
  for (const c of L) {
    // havadan düşüş / zıplama
    if (c.y > 0 || c.vy > 0) { c.vy -= 30 * dt; c.y += c.vy * dt; if (c.y <= 0 && !c.dus) { if (Math.hypot(c.x, c.z) <= G.r + 0.2) { c.y = 0; c.vy = 0; } } }
    if (c.dus) { c.vy -= 30 * dt; c.y += c.vy * dt; c.x += c.vx * dt; c.z += c.vz * dt; if (c.y < -9) elen(c); continue; }
    if (G.faz === 'tur' && c.y <= 0.01) {
      c.cd -= dt; if (c.cd <= 0) hucum(c, c.bot ? 0.85 : 1);
      if ((c.bot || c.id.startsWith('demo:')) && simdi > c.botDevT && c.dev < simdi) { c.botDevT = simdi + rnd(25e3, 45e3); c.devSon = simdi; c.dev = simdi + 8000; io.emit('dev', { n: c.no, ad: c.ad, bot: c.bot ? 1 : 0 }); akis({ t: 'd', m: `${c.bot ? '' : '@'}${c.ad} DEV oldu!` }); }   // botlar ve yönetimden eklenen demo kullanıcılar ara ara kendiliğinden dev olur
      // boştayken merkeze doğru hafif yürü (kenardan uzaklaşmaya çalışır)
      const d = Math.hypot(c.x, c.z); c.hareket += dt; if (d > G.r * 0.5) { const k = d > G.r * 0.8 ? 11 : 6; c.vx -= (c.x / d) * k * dt; c.vz -= (c.z / d) * k * dt; } else { c.vx += Math.cos(c.hareket * 0.7 + c.no) * 2 * dt; c.vz += Math.sin(c.hareket * 0.7 + c.no) * 2 * dt; }
      c.vx += G.ruzgar[0] * dt; c.vz += G.ruzgar[1] * dt;
    }
    c.vx *= Math.pow(surt, dt * 20); c.vz *= Math.pow(surt, dt * 20); c.x += c.vx * dt; c.z += c.vz * dt;
    // kenardan düştü mü
    if (c.y <= 0.01 && Math.hypot(c.x, c.z) > G.r + 0.15) { c.dus = 1; c.vy = 2; io.emit('dus', { n: c.no }); }
  }
  // çarpışmalar (zıplatan, abartılı)
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j]; if (a.dus || b.dus || a.olu || b.olu || Math.abs(a.y - b.y) > 1.2) continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), r = yaricap(a) + yaricap(b); if (d >= r || d < 1e-4) continue;
    const nx = dx / d, nz = dz / d, ma = kutle(a), mb = kutle(b), ust = (r - d) / (ma + mb); a.x -= nx * ust * mb; a.z -= nz * ust * mb; b.x += nx * ust * ma; b.z += nz * ust * ma;
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz; if (rv > 0) continue;
    const e = 1.3, jj = -(1 + e) * rv / (1 / ma + 1 / mb); a.vx -= (jj / ma) * nx; a.vz -= (jj / ma) * nz; b.vx += (jj / mb) * nx; b.vz += (jj / mb) * nz;
    const sert = Math.abs(rv); if (sert > 4) { const hz = Math.hypot(a.vx, a.vz) > Math.hypot(b.vx, b.vz); a.son = b; a.sonT = simdi; b.son = a; b.sonT = simdi; io.volatile.emit('carp', { x: Math.round((a.x + b.x) * 5), z: Math.round((a.z + b.z) * 5), g: Math.min(3, Math.round(sert / 6)) }); }
  }
  if (G.faz === 'tur') { olayKontrol(simdi); turKontrol(simdi); }
}
function elen(c) {
  if (c.olu) return; c.olu = Date.now(); const k = c.son && simdi_() - c.sonT < 4000 ? c.son : null;
  let m; if (k && k !== c) { k.itme++; if (!k.bot) { const s = SKOR[k.id]; if (s) s.itme = (s.itme || 0) + 1; } k.seri = k.seri.filter((t) => simdi_() - t < 6000); k.seri.push(simdi_()); m = `@${k.ad}, @${c.ad} adlı rakibi lava itti!`; }
  else m = `@${c.ad} lava düştü!`;
  const kalan = [...G.k.values()].filter((x) => !x.olu).length;
  io.emit('elen', { n: c.no, k: k ? k.no : 0, seri: k ? k.seri.length : 0, kalan }); akis({ t: 'e', m });
  if (G.faz === 'tur' && kalan === 3) io.emit('duyuru', 'SON 3!'); if (G.faz === 'tur' && kalan === 2) io.emit('duyuru', 'FİNAL DÜELLO!');
}
const simdi_ = () => Date.now();
setInterval(() => { try { adim(); } catch (e) { console.error(e); } }, A.DT * 1000);
// yayın (12/sn): [no, x*10, z*10, y*10, bayrak] bayrak: 1 güç, 2 dev, 4 düşüyor
setInterval(() => { const s = Date.now(), d = []; for (const c of G.k.values()) { if (c.olu) continue; d.push(c.no, Math.round(c.x * 10), Math.round(c.z * 10), Math.round(c.y * 10), (c.guc > s ? 1 : 0) | (c.dev > s ? 2 : 0) | (c.dus ? 4 : 0)); } io.volatile.emit('d', { r: Math.round(G.r * 100), a: d }); }, 80);

// ── sürpriz olaylar (her ~20 sn): kaygan zemin, rüzgar, bomba yağmuru ──
function olayKontrol(simdi) {
  if (G.ruzgar[0] || G.ruzgar[1]) { if (simdi > G.olaySon + 6000) { G.ruzgar = [0, 0]; } }
  if (simdi - G.basla < 14e3 || simdi - G.olaySon < 20e3) return; G.olaySon = simdi;
  const tip = ['buz', 'ruzgar', 'bomba'][Math.floor(Math.random() * 3)];
  if (tip === 'buz') { G.buz = simdi + 6000; io.emit('olay', { tip, sure: 6000 }); akis({ t: 'd', m: 'ZEMİN BUZ TUTTU! Herkes kayıyor' }); }
  if (tip === 'ruzgar') { const a = Math.random() * Math.PI * 2; G.ruzgar = [Math.cos(a) * 9, Math.sin(a) * 9]; io.emit('olay', { tip, a, sure: 6000 }); akis({ t: 'd', m: 'FIRTINA ÇIKTI!' }); }
  if (tip === 'bomba') { const L = []; for (let i = 0; i < 6; i++) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * G.r * 0.8; L.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, g: 1300 + i * 450 }); } io.emit('olay', { tip, dus: L.map((b) => ({ x: Math.round(b.x * 10), z: Math.round(b.z * 10), g: b.g })) }); akis({ t: 'd', m: 'BOMBA YAĞMURU!' }); for (const b of L) setTimeout(() => G.faz === 'tur' && bomba(b.x, b.z, null, 5, 15), b.g); }
}

// ── tur ──
function turKontrol(simdi) {
  const kalan = [...G.k.values()].filter((c) => !c.olu && !c.dus); const herkesIndi = simdi - G.basla > 6000;
  if (herkesIndi && kalan.length <= 1) return turBitir(kalan[0] || null);
  if (simdi > G.bitis) { kalan.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)); turBitir(kalan[0] || null); }
}
function turBitir(k) {
  if (G.faz !== 'tur') return; G.faz = 'ara'; G.kazanan = k ? k.no : 0; G.bitis = Date.now() + A.ARA;
  if (k && !k.bot) { const s = SKOR[k.id]; if (s) s.kazan = (s.kazan || 0) + 1; yaz(SKOR_DOSYA, SKOR); }
  const itici = [...G.k.values()].filter((c) => c.itme > 0).sort((a, b) => b.itme - a.itme).slice(0, 3).map((c) => ({ ad: c.ad, pp: c.pp, r: c.renk, i: c.itme, bot: c.bot }));
  io.emit('faz', { ...ozet(), kz: k ? bilgi(k) : null, itici }); io.emit('lider', liderler()); akis({ t: 'w', m: k ? `@${k.ad} TURU KAZANDI!` : 'Kimse ayakta kalmadı!' });
  setTimeout(yeniTur, A.ARA);
}
function yeniTur() {
  G.faz = 'tur'; G.tur++; G.basla = Date.now(); G.bitis = G.basla + A.TUR_MAX; G.r = A.R0; G.buz = 0; G.ruzgar = [0, 0]; G.olaySon = Date.now(); G.kazanan = null;
  const eski = [...G.k.values()].filter((c) => !c.bot); G.k.clear(); io.emit('sifirla', ozet());
  const sim = Date.now(), giris = new Map();
  for (const c of eski) if (sim - (c.sonMesaj || c.olu || sim) < 15 * 60e3) giris.set(c.id, { id: c.id, ad: c.ad, pp: c.pp });   // son 15 dk'da oynayanlar otomatik devam
  for (const [id, b] of BEKLEYEN) giris.set(id, b); BEKLEYEN.clear();
  for (const b of [...giris.values()].slice(0, A.MAX)) { const c = karakter(b.id, b.ad, b.pp, false); c.sonMesaj = sim; }
  botlariDoldur(); io.emit('faz', ozet()); akis({ t: 'j', m: `Tur ${G.tur} başladı!` });
}
function ozet() { return { f: G.faz, t: G.tur, basla: G.basla, b: G.bitis, r: G.r, now: Date.now() }; }
function liderler() { return Object.entries(SKOR).filter(([, s]) => s.kazan > 0).sort((a, b) => b[1].kazan - a[1].kazan || (b[1].itme || 0) - (a[1].itme || 0)).slice(0, 10).map(([id, s]) => ({ id, ad: s.ad, pp: s.pp, k: s.kazan, i: s.itme || 0 })); }
yeniTur();
// ── YouTube canlı sohbet ──
const YT = { durum: 'kapalı', hata: '', kaynak: '', dur: null, gor: new Set() };
const ytGor = (id) => { if (YT.gor.has(id)) return true; YT.gor.add(id); if (YT.gor.size > 6000) YT.gor = new Set([...YT.gor].slice(-2500)); return false; };
async function ytApi(videoId) {
  const key = process.env.YT_API_KEY; let calis = true; YT.dur = () => { calis = false; };
  const v = await (await fetch(`https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}&key=${key}`)).json();
  const chat = v.items?.[0]?.liveStreamingDetails?.activeLiveChatId; if (!chat) throw new Error('Bu videoda aktif canlı sohbet yok');
  YT.durum = 'bağlı'; YT.kaynak = 'YouTube API'; let token = '', ilk = true;
  while (calis) {
    const r = await (await fetch(`https://www.googleapis.com/youtube/v3/liveChat/messages?liveChatId=${chat}&part=snippet,authorDetails&maxResults=200${token ? '&pageToken=' + token : ''}&key=${key}`)).json();
    if (r.error) throw new Error(r.error.message); token = r.nextPageToken || token;
    for (const m of r.items || []) { if (ytGor(m.id) || ilk) continue; const a = m.authorDetails || {}; sohbet({ id: 'yt:' + a.channelId, ad: a.displayName, pp: a.profileImageUrl, mesaj: m.snippet?.displayMessage || '' }); }
    ilk = false; await new Promise((ok) => setTimeout(ok, Math.max(4000, r.pollingIntervalMillis || 5000)));
  }
}
async function ytYoutubei() {   // anahtarsız, birincil: youtubei.js (YouTube'un kendi uygulama arayüzü; en yaygın ve bakımı süren kütüphane)
  const { Innertube, YTNodes } = await import('youtubei.js'); const yt = await Innertube.create({ retrieve_player: false });
  let vid = AYAR.video;
  if (!vid && AYAR.kanal) { const e = await yt.resolveURL(AYAR.kanal.startsWith('@') ? `https://www.youtube.com/${AYAR.kanal}/live` : `https://www.youtube.com/channel/${AYAR.kanal}/live`); vid = e?.payload?.videoId; if (!vid) throw new Error('Kanalda açık canlı yayın bulunamadı'); }
  const info = await yt.getInfo(vid), lc = info.getLiveChat(); if (!lc) throw new Error('Bu videoda canlı sohbet yok (yayın açık mı, sohbet açık mı?)');
  YT.dur = () => { try { lc.stop(); } catch (e) {} };
  // hızlı mod: kütüphanenin mesajları zamana yayan kuyruğunu atla → mesajlar gelir gelmez işlenir, sohbet ~2 sn'de bir yoklanır (gecikme ~8 sn → ~2 sn)
  const isle = (a) => {
    if (!a.is(YTNodes.AddChatItemAction)) return; const it = a.as(YTNodes.AddChatItemAction).item;
    if (!it || !(it.is(YTNodes.LiveChatTextMessage) || it.is(YTNodes.LiveChatPaidMessage))) return; if (ytGor(it.id)) return;
    const au = it.author || {}; sohbet({ id: 'yt:' + (au.id || au.name), ad: String(au.name || '').replace(/^@/, ''), pp: au.thumbnails?.[0]?.url, mesaj: it.message?.toString() || '' });
  };
  const sq = lc.smoothed_queue, cb = sq && sq.callback;
  if (sq && typeof cb === 'function' && typeof sq.enqueueActionGroup === 'function') sq.enqueueActionGroup = (g) => { for (const x of g || []) { try { isle(x); } catch (e) {} } cb([]); };
  else lc.on('chat-update', isle);   // kütüphane değişirse normal (yavaş) yol
  lc.on('error', (e) => { YT.hata = String(e?.message || e).slice(0, 200); });
  lc.on('end', () => { YT.durum = 'bitti'; setTimeout(ytBaglan, 30e3); });
  lc.start(); YT.durum = 'bağlı'; YT.kaynak = 'youtubei.js';
}
async function ytKutuphane(opt) {   // anahtarsız, yedek: youtube-chat
  const { LiveChat } = require('youtube-chat'); const lc = new LiveChat(opt); YT.dur = () => { try { lc.stop(); } catch (e) {} };
  lc.on('chat', (c) => { if (ytGor(c.id)) return; sohbet({ id: 'yt:' + (c.author?.channelId || c.author?.name), ad: c.author?.name, pp: c.author?.thumbnail?.url, mesaj: (c.message || []).map((p) => p.text || p.emojiText || '').join('') }); });
  lc.on('error', (e) => { YT.hata = String(e?.message || e).slice(0, 200); }); lc.on('end', () => { YT.durum = 'bitti'; });
  if (!(await lc.start())) throw new Error('Canlı yayın bulunamadı (yayın açık mı, kimlik doğru mu?)'); YT.durum = 'bağlı'; YT.kaynak = 'youtube-chat';
}
function ytAyikla(x) {   // her biçimi kabul et: watch?v=, /live/, youtu.be/, studio.youtube.com/video/.../livestreaming, çıplak kimlik, @kanal, UC... kanal kimliği
  x = String(x || '').trim(); let m;
  if ((m = x.match(/[?&]v=([\w-]{11})/)) || (m = x.match(/(?:youtu\.be|\/live|\/video|\/shorts|\/embed)\/([\w-]{11})/))) return { video: m[1], kanal: '' };
  if ((m = x.match(/(UC[\w-]{22})/))) return { video: '', kanal: m[1] };
  if ((m = x.match(/@([\w.-]{3,40})/))) return { video: '', kanal: '@' + m[1] };
  if (/^[\w-]{11}$/.test(x)) return { video: x, kanal: '' };
  return { video: '', kanal: '' };
}
async function ytBaglan() {
  if (YT.dur) { try { YT.dur(); } catch (e) {} YT.dur = null; } YT.durum = 'kapalı'; YT.hata = ''; if (!AYAR.video && !AYAR.kanal) return; YT.durum = 'bağlanıyor';
  try { if (process.env.YT_API_KEY && AYAR.video) await ytApi(AYAR.video); else { try { await ytYoutubei(); } catch (e1) { const h1 = 'youtubei: ' + String(e1.message || e1).slice(0, 140); try { await ytKutuphane(AYAR.video ? { liveId: AYAR.video } : AYAR.kanal.startsWith('@') ? { handle: AYAR.kanal } : { channelId: AYAR.kanal }); } catch (e2) { throw new Error(h1 + ' | youtube-chat: ' + String(e2.message || e2).slice(0, 120)); } } } }
  catch (e) { YT.durum = 'hata'; YT.hata = String(e.message || e).slice(0, 200); setTimeout(() => YT.durum === 'hata' && ytBaglan(), 60e3); }
}
ytBaglan();

// ── HTTP ──
app.disable('x-powered-by'); app.use(express.json({ limit: '20kb' }));
app.get('/', (q, r) => r.sendFile(path.join(__dirname, 'index.html')));
app.get('/saglik', (q, r) => r.json({ ok: true, faz: G.faz, tur: G.tur, karakter: G.k.size, yt: YT.durum }));
const MODEL_B64 = {};
const MODEL_YON = {};
const MODEL_BUF = {}; for (const k in MODEL_B64) MODEL_BUF[k] = Buffer.from(MODEL_B64[k], 'base64');
app.get('/model/liste.json', (q, r) => r.json(Object.keys(MODEL_BUF)));
app.get('/model/:ad.glb', (q, r) => { const b = MODEL_BUF[q.params.ad]; if (!b) return r.status(404).end(); r.set({ 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'public, max-age=604800' }).send(b); });
const PP = new Map();
app.get('/pp', async (q, r) => {
  try { const u = new URL(String(q.query.u || '')); if (u.protocol !== 'https:' || !/(^|\.)(ggpht\.com|googleusercontent\.com|ytimg\.com)$/.test(u.hostname)) return r.status(400).end();
    let c = PP.get(u.href); if (!c) { const f = await fetch(u.href); if (!f.ok) return r.status(404).end(); c = { t: f.headers.get('content-type') || 'image/jpeg', b: Buffer.from(await f.arrayBuffer()) }; if (c.b.length > 300e3) return r.status(413).end(); PP.set(u.href, c); if (PP.size > 800) PP.delete(PP.keys().next().value); }
    r.set({ 'Content-Type': c.t, 'Cache-Control': 'public, max-age=86400' }).send(c.b); } catch (e) { r.status(400).end(); }
});
const yetki = (q) => ADMIN && q.body?.s === ADMIN;
app.get('/yonetim', (q, r) => r.send(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yönetim — ${OYUN_ADI}</title>
<style>body{font:15px system-ui,sans-serif;background:#111;color:#eee;max-width:560px;margin:auto;padding:18px}input,button{font:inherit;padding:9px;border-radius:8px;border:1px solid #444;background:#1c1c1c;color:#eee;width:100%;margin:4px 0 10px;box-sizing:border-box}button{background:#c62828;cursor:pointer}pre{background:#000;padding:10px;border-radius:8px;white-space:pre-wrap}</style></head><body>
<h2>${OYUN_ADI} — Yönetim</h2>${ADMIN ? '' : '<p style="color:#f66">ADMIN_SIFRE ortam değişkeni tanımlı değil; panel kapalı.</p>'}
<label>Şifre</label><input id="s" type="password"><label>Canlı yayın linki veya video kimliği</label><input id="v" value="${AYAR.video}"><label>veya Kanal kimliği (UC...)</label><input id="k" value="${AYAR.kanal}">
<button onclick="g('baglan',{video:v.value,kanal:k.value})">Kaydet ve sohbete bağlan</button>
<h3>Demo kullanıcı</h3><label>Kullanıcı adı</label><input id="da" placeholder="ör. Ahmet">
<button onclick="g('demo_ekle',{ad:da.value})" style="background:#2e7d32">Demo kullanıcıyı oyuna ekle</button><label>Bu kullanıcı adına mesaj (karakterin üstünde balon olur ve hücum ettirir)</label><input id="dm" placeholder="ör. hadi kırmızı!"><button onclick="g('demo_mesaj',{ad:da.value,mesaj:dm.value})" style="background:#1565c0">Mesaj yazdır</button><button onclick="g('demo_mesaj',{ad:da.value,mesaj:'bomba'})" style="background:#e65100">Bomba patlat</button><button onclick="g('demo_mesaj',{ad:da.value,mesaj:'dev'})" style="background:#6a1b9a">Dev yap</button><button onclick="g('demo_cikar',{ad:da.value})" style="background:#555">Oyundan çıkar</button><button onclick="g('demo_liste',{})" style="background:#444">Demo kullanıcıları listele</button><h3>Test</h3>
<button onclick="g('test',{n:20})" style="background:#444">Test: 20 sahte izleyici katılsın</button><button onclick="g('testdev',{})" style="background:#444">Test: sahte izleyiciler mesaj yazsın / bomba / dev</button><button onclick="g('olay',{})" style="background:#444">Test: sürpriz olay</button><button onclick="g('durum',{})" style="background:#444">Durum</button><pre id="o"></pre>
<script>async function g(a,b){b.s=s.value;const r=await fetch('/yonetim/'+a,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});o.textContent=JSON.stringify(await r.json(),null,1)}</script></body></html>`));
const MESAJLAR = ['hadi kırmızı!', 'mavi geliyor', 'saldırın', 'kale bizim', 'lol', 'yazın yazın', 'güç bizde', 'ezin onları', 'efsane', 'gg'];
app.post('/yonetim/:is', (q, r) => {
  if (!yetki(q)) return r.status(403).json({ hata: 'şifre yanlış' }); const b = q.body || {};
  if (q.params.is === 'baglan') { const g = ytAyikla(b.video); AYAR.video = g.video; AYAR.kanal = String(b.kanal || '').trim().slice(0, 64) || g.kanal; yaz(AYAR_DOSYA, AYAR); ytBaglan(); }
  if (q.params.is === 'test') for (let i = 0; i < Math.min(60, b.n | 0); i++) sohbet({ id: 'test' + Date.now() + i, ad: 'test_' + (1000 + Math.floor(Math.random() * 9000)), mesaj: 'katıl' });
  if (q.params.is === 'testdev') { let i = 0; for (const o of G.k.values()) if (o.id.startsWith('test')) sohbet({ id: o.id, ad: o.ad, mesaj: i++ % 5 === 0 ? 'bomba' : i % 7 === 0 ? 'dev' : MESAJLAR[i % MESAJLAR.length] }); }
  if (q.params.is === 'olay') G.olaySon = 0;
  const dAd = temiz(b.ad, 24).replace(/^@+/, ''), dId = 'demo:' + dAd.toLowerCase();
  if (q.params.is.startsWith('demo_') && q.params.is !== 'demo_liste' && !dAd) return r.json({ hata: 'kullanıcı adı yaz' });
  if (q.params.is === 'demo_ekle') { if (G.k.has(dId) && !G.k.get(dId).olu) return r.json({ hata: 'bu adla demo kullanıcı zaten arenada' }); sohbet({ id: dId, ad: dAd, mesaj: 'katıl' }); }
  if (q.params.is === 'demo_mesaj') { if (!G.k.has(dId)) return r.json({ hata: 'önce bu kullanıcıyı ekle' }); sohbet({ id: dId, ad: dAd, mesaj: String(b.mesaj || 'hadi!') }); }
  if (q.params.is === 'demo_cikar') { const o = G.k.get(dId); if (o) { G.k.delete(dId); BEKLEYEN.delete(dId); io.emit('cik', o.no); } }
  if (q.params.is.startsWith('demo_')) return r.json({ ok: true, demo: [...G.k.values()].filter((o) => o.id.startsWith('demo:')).map((o) => ({ ad: o.ad, durum: o.olu ? 'elendi' : 'arenada', itme: o.itme })), bekleyen: [...BEKLEYEN.keys()].filter((k) => k.startsWith('demo:')) });
  if (q.params.is === 'bitir') turBitir([...G.k.values()].find((c) => !c.olu) || null);
  if (q.params.is === 'sohbet') sohbet({ id: String(b.id || 'el'), ad: b.ad, pp: b.pp, mesaj: b.mesaj });
  r.json({ ok: true, ayar: AYAR, yt: { durum: YT.durum, kaynak: YT.kaynak, hata: YT.hata }, faz: G.faz, tur: G.tur, platform: +G.r.toFixed(1), karakter: G.k.size });
});
const yasal = (b, ic) => `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${b} — ${OYUN_ADI}</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px;background:#0f1115;color:#e6edf3}h1,h2{color:#ff5252}a{color:#ff8a80}</style></head><body><h1>${b}</h1>${ic}<p><a href="/">Oyuna dön</a></p></body></html>`;
app.get(['/gizlilik', '/privacy'], (q, r) => r.send(yasal('Gizlilik Politikası', `<p>Son güncelleme: ${new Date().toISOString().slice(0, 10)}</p><h2>Toplanan veriler</h2><p>YouTube canlı sohbeti üzerinden katılan izleyicilerin herkese açık YouTube adı, profil fotoğrafı bağlantısı, kanal kimliği ve sohbet mesajları yalnızca oyunda göstermek ve skor tablosu için işlenir. Ad, e-posta, telefon veya konum istemiyoruz.</p><h2>Reklamlar</h2><p>Android uygulaması Unity Ads ile reklam gösterebilir: <a href="https://unity.com/legal/game-player-and-app-user-privacy-policy">Unity gizlilik politikası</a>.</p><h2>Silme</h2><p>Skor tablosundan adının kaldırılmasını yayın sohbetinden veya Play Store sayfasındaki iletişim adresinden isteyebilirsin.</p><h2>Çocuklar</h2><p>Uygulama 13 yaş altı çocuklara yönelik değildir.</p>`)));
app.get(['/kosullar', '/terms'], (q, r) => r.send(yasal('Kullanım Koşulları', `<p>${OYUN_ADI}, canlı yayın izleyicilerinin sohbetle katıldığı ücretsiz bir oyundur. Gerçek parayla satın alma yoktur. Hakaret içeren adlar ve mesajlar oyundan çıkarılabilir. YouTube, Google LLC'nin markasıdır; bu oyun YouTube ile bağlantılı değildir. Dokular ve gökyüzü: Poly Haven (CC0).</p>`)));
io.on('connection', (so) => {
  so.emit('baslangic', { ...ozet(), k: [...G.k.values()].filter((c) => !c.olu).map(bilgi), lider: liderler(), akis: G.akis.slice(-6), oyun: OYUN_ADI });
  so.on('reklam_ayar', (_, cb) => cb && cb({ unity: /^\d{5,10}$/.test(process.env.UNITY_GAME_ID || '') ? process.env.UNITY_GAME_ID : '', test: process.env.UNITY_TEST === '1', rw: process.env.UNITY_RW || 'Rewarded_Android' }));
});
const PORT = process.env.PORT || 3000;
sunucu.listen(PORT, () => console.log(`${OYUN_ADI} :${PORT} · YouTube: ${AYAR.video || AYAR.kanal || 'ayarlanmadı'}`));
