// Colonio on Cloudflare: website, lobbies, matches, accounts and Elo in one place.
// - The files in ../client are served by Cloudflare itself (see "assets" in wrangler.jsonc).
// - One Durable Object, "Hub", holds every lobby and match in memory and every account in its own SQLite database.
//   A single object that never sleeps uses about 11,000 of the 13,000 GB-s a day in the free plan, so it can't go over.
// - The Hub does not run the game: every player's browser runs the same match from the same seed and orders (lockstep).
// - Google sign-in still goes through Firebase Authentication; the Hub checks the sign-in token itself.
import { DurableObject } from 'cloudflare:workers';

const FIREBASE_PROJECT = 'jopium-243b1';
const FIREBASE_HOST = `${FIREBASE_PROJECT}.firebaseapp.com`;
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type,x-import-key', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-max-age': '86400' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('ok');
    // Google sign-in runs through this site (/__/auth/...); every such request is passed on unchanged to Firebase's own pages
    if (url.pathname.startsWith('/__/')) {
      const headers = new Headers(req.headers); headers.delete('host');
      return fetch(`https://${FIREBASE_HOST}${url.pathname}${url.search}`, { method: req.method, headers, body: req.body, redirect: 'manual' });
    }
    if (url.pathname.startsWith('/api/') && req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === '/api/ping') return json({ colonio: true });
    if (url.pathname === '/ws' || url.pathname.startsWith('/api/')) return env.HUB.get(env.HUB.idFromName('main')).fetch(req);
    return env.ASSETS.fetch(req);
  },
};

// ---------------------------------------------------------------- sign-in tokens
const b64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
let keys = null, keysUntil = 0;
async function googleKeys(fresh) {
  if (keys && !fresh && Date.now() < keysUntil) return keys;
  const r = await fetch(KEYS_URL); if (!r.ok) throw new Error('keys unavailable');
  const age = +((r.headers.get('cache-control') || '').match(/max-age=(\d+)/) || [])[1] || 3600;
  keys = (await r.json()).keys; keysUntil = Date.now() + age * 1000;
  return keys;
}
// returns the account id, or null when the token isn't a valid, current sign-in for this Firebase project
async function verifyToken(token) {
  try {
    const [h, p, s] = String(token).split('.'); if (!s) return null;
    const td = new TextDecoder(), head = JSON.parse(td.decode(b64(h))), body = JSON.parse(td.decode(b64(p))), now = Date.now() / 1000;
    if (head.alg !== 'RS256' || body.aud !== FIREBASE_PROJECT || body.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT}`) return null;
    if (!(body.exp > now) || !(body.iat <= now + 60) || !(body.auth_time <= now + 60) || typeof body.sub !== 'string' || !body.sub || body.sub.length > 128) return null;
    const jwk = (await googleKeys()).find(k => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(s), new TextEncoder().encode(`${h}.${p}`)) ? body.sub : null;
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- helpers
const ELO_STEP = 20;
const GRACE_S = 15;            // extra seconds after the turn timer before the server ends a turn for slow players
const MAX_ORDERS = 400;        // per player per turn
const MAX_MSG = 256 * 1024;    // longest message a player may send
const SILENT_MS = 150000;      // a player's browser says hello every 25 s; this long without a word means it's gone
const PIC_OK = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const NAME_OK = /^[A-Za-z0-9_]{3,16}$/;
const picOk = p => typeof p === 'string' && p.length < 60000 && (p === '' || PIC_OK.test(p));
const rnd = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
const pick = (v, list, def) => (list.includes(v) ? v : def);
const send = (c, m) => { try { if (c && c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); } catch (e) { /* already gone */ } };
// achievements and finished tutorials: a small object of simple values
const flags = o => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const e = Object.entries(o);
  if (e.length > 60 || e.some(([k, v]) => !/^\w{1,24}$/.test(k) || !(typeof v === 'boolean' || Number.isFinite(v)))) return null;
  return JSON.stringify(o);
};

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // score orders the leaderboard: Elo first, then whoever reached it earlier (null until the first rated match)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS users(uid TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, pic TEXT NOT NULL DEFAULT '', elo INTEGER NOT NULL DEFAULT 1000,
      games INTEGER NOT NULL DEFAULT 0, score INTEGER, elo_at INTEGER, tut INTEGER NOT NULL DEFAULT 0, tuts TEXT NOT NULL DEFAULT '{}', ach TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL)`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS users_score ON users(score)');
    this.rooms = new Map();     // code -> room
    this.clients = new Set();
    this.sweep = null;
  }
  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0]; }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      const [client, server] = Object.values(new WebSocketPair());
      server.accept(); this.join(server);
      return new Response(null, { status: 101, webSocket: client });
    }
    try { return await this.api(req, url.pathname); }
    catch (e) { console.error(url.pathname, e); return json({ err: 'server' }, 500); }
  }

  // ---------------------------------------------------------------- accounts
  user(uid) {
    const u = this.one('SELECT * FROM users WHERE uid=?', uid); if (!u) return null;
    return { uid: u.uid, name: u.name, pic: u.pic, elo: u.elo, games: u.games, score: u.score, tut: !!u.tut, tuts: JSON.parse(u.tuts), ach: JSON.parse(u.ach) };
  }
  freeName() {
    for (let i = 0; i < 400; i++) { const n = 'player' + (1 + rnd(i < 40 ? 10000 : 10000000)); if (!this.one('SELECT 1 FROM users WHERE name=?', n)) return n; }
    throw new Error('no free nickname');
  }
  async api(req, path) {
    let body = null;
    if (req.method === 'POST') {
      const t = await req.text(); if (t.length > 4e6) return json({ err: 'too big' }, 413);
      try { body = JSON.parse(t); } catch (e) { /* not JSON */ }
      if (!body || typeof body !== 'object') return json({ err: 'bad request' }, 400);
    } else if (req.method !== 'GET') return json({ err: 'bad request' }, 405);
    if (path === '/api/import' && body) return this.importPlayers(req, body);

    const uid = await verifyToken((req.headers.get('authorization') || '').replace(/^Bearer /, ''));
    if (path === '/api/board' && !body) return json(this.board(uid));
    if (!uid) return json({ err: 'sign in' }, 401);
    if (path === '/api/me' && !body) {
      let u = this.user(uid), fresh = false;
      // a new account: default picture, nickname player + a free number, Elo 1000
      if (!u) { this.sql.exec('INSERT INTO users(uid,name,created) VALUES(?,?,?)', uid, this.freeName(), Date.now()); u = this.user(uid); fresh = true; }
      return json({ user: u, fresh });
    }
    if (!this.user(uid)) return json({ err: 'no account' }, 404);
    if (path === '/api/name' && body) {
      if (!NAME_OK.test(body.name || '')) return json({ err: 'bad name' }, 400);
      if (this.one('SELECT 1 FROM users WHERE name=? AND uid<>?', body.name, uid)) return json({ err: 'taken' }, 409);
      this.sql.exec('UPDATE users SET name=? WHERE uid=?', body.name, uid);
      return json({ ok: true });
    }
    // a player can change only their picture, tutorial progress and achievements; Elo and games change only in rate()
    if (path === '/api/me' && body) {
      const tuts = 'tuts' in body ? flags(body.tuts) : undefined, ach = 'ach' in body ? flags(body.ach) : undefined;
      if (tuts === null || ach === null || ('pic' in body && !picOk(body.pic))) return json({ err: 'bad request' }, 400);
      if ('pic' in body) this.sql.exec('UPDATE users SET pic=? WHERE uid=?', body.pic, uid);
      if (body.tut === true) this.sql.exec('UPDATE users SET tut=1 WHERE uid=?', uid);
      if (tuts) this.sql.exec('UPDATE users SET tuts=? WHERE uid=?', tuts, uid);
      if (ach) this.sql.exec('UPDATE users SET ach=? WHERE uid=?', ach, uid);
      return json({ ok: true });
    }
    return json({ err: 'not found' }, 404);
  }
  // the top 100 by Elo, plus your own place when you are lower
  board(uid) {
    const top = this.sql.exec('SELECT uid,name,pic,elo,games,score FROM users WHERE score IS NOT NULL ORDER BY score DESC LIMIT 100').toArray();
    let me = null;
    if (uid && !top.some(r => r.uid === uid)) {
      const u = this.one('SELECT uid,name,pic,elo,games,score FROM users WHERE uid=? AND score IS NOT NULL', uid);
      if (u) me = { ...u, place: 1 + this.one('SELECT COUNT(*) AS n FROM users WHERE score>?', u.score).n };
    }
    return { top, me };
  }
  // copying the players over from Firebase (tools/copy_players.mjs). Works only while the IMPORT_KEY secret is set in Cloudflare.
  importPlayers(req, body) {
    const key = this.env.IMPORT_KEY;
    if (!key || key.length < 12 || req.headers.get('x-import-key') !== key) return json({ err: 'import is off, or the key is wrong' }, 403);
    if (body.reset === true) this.sql.exec('DELETE FROM users');
    const list = Array.isArray(body.users) ? body.users : [], int = (v, d) => (Number.isSafeInteger(v) && v >= 0 ? v : d), bad = [];
    this.ctx.storage.transactionSync(() => {
      for (const u of list) {
        if (!u || typeof u.uid !== 'string' || !u.uid || !NAME_OK.test(u.name || '')) { bad.push(u && u.uid); continue; }
        // someone who just signed up here holds this nickname: the player from Firebase had it first
        const other = this.one('SELECT uid FROM users WHERE name=? AND uid<>?', u.name, u.uid);
        if (other) this.sql.exec('UPDATE users SET name=? WHERE uid=?', this.freeName(), other.uid);
        this.sql.exec('INSERT OR REPLACE INTO users(uid,name,pic,elo,games,score,elo_at,tut,tuts,ach,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          u.uid, u.name, picOk(u.pic) ? u.pic : '', int(u.elo, 1000), int(u.games, 0), int(u.score, null), int(u.eloAt, null), u.tut ? 1 : 0, flags(u.tuts) || '{}', flags(u.ach) || '{}', int(u.created, Date.now()));
      }
    });
    return json({ ok: true, total: this.one('SELECT COUNT(*) AS n FROM users').n, bad });
  }

  // ---------------------------------------------------------------- Elo
  // winner +20, every other player -20 (never below 0). winSeat -1: nobody won (everyone -20); 'draw': stalemate, everyone +10.
  rate(r, winSeat, why) {
    if (r.rated) return; r.rated = true;
    const uids = r.seatUids || [];
    if (r.desync || uids.length < 2 || uids.some(u => !u) || new Set(uids).size !== uids.length) { console.log(`room ${r.code}: not rated (${r.desync ? 'desync' : 'a seat without an account'})`); return; }
    const out = [], now = Date.now(), sec = Math.floor(now / 1000);
    try {
      this.ctx.storage.transactionSync(() => {
        uids.forEach((uid, i) => {
          let u = this.one('SELECT elo,games FROM users WHERE uid=?', uid);
          if (!u) { this.sql.exec('INSERT INTO users(uid,name,created) VALUES(?,?,?)', uid, this.freeName(), now); u = { elo: 1000, games: 0 }; }
          const after = Math.max(0, u.elo + (winSeat === 'draw' ? 10 : i === winSeat ? ELO_STEP : -ELO_STEP)), games = u.games + 1;
          this.sql.exec('UPDATE users SET elo=?,games=?,score=?,elo_at=? WHERE uid=?', after, games, after * 1e10 + (1e10 - sec), now, uid);
          out.push({ seat: i, before: u.elo, after, games, first: games === 1 });
        });
      });
    } catch (e) { console.error(`room ${r.code}: Elo update failed:`, e); return; }
    console.log(`room ${r.code}: rated (${why}), result ${winSeat}`);
    for (const x of out) { const p = r.players.find(q => q.seat === x.seat && q.room === r); if (p) send(p, { t: 'elo', ...x }); }
  }
  // every screen still in the match reports the winner it saw; a winner is accepted when they all agree
  // (or 60 s after the first report with nobody disagreeing); any disagreement means the match is not rated
  onResult(r, c, winner) {
    if (r.rated || r.void || !Number.isInteger(winner) || winner < 0 || winner >= r.seatUids.length) return;
    r.reports.set(c.seat, winner);
    if (new Set(r.reports.values()).size > 1) { r.void = true; console.warn(`room ${r.code}: players disagree on the winner, not rated`); return; }
    if ([...r.active].every(s => r.reports.has(s))) return this.rate(r, winner, 'all agreed');
    if (!r.resultTimer) r.resultTimer = setTimeout(() => { if (!r.void) this.rate(r, winner, 'reported'); }, 60000);
  }

  // ---------------------------------------------------------------- lobbies and matches
  newCode() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (;;) { let c = ''; for (let i = 0; i < 4; i++) c += A[rnd(A.length)]; if (!this.rooms.has(c)) return c; }
  }
  sendLobby(r) {
    const players = r.players.map(p => ({ name: p.name, pic: p.pic }));
    for (const p of r.players) send(p, { t: 'lobby', room: { code: r.code, name: r.name, mode: r.mode, per: r.per, timer: r.timer, need: r.need, host: r.players[0] === p, players } });
  }
  openLobbies(ver) {
    return [...this.rooms.values()].filter(r => r.state === 'lobby' && r.ver === ver && r.players.length < r.need)
      .map(r => ({ code: r.code, name: r.name, mode: r.mode, timer: r.timer, per: r.per, players: r.players.length, need: r.need }));
  }
  leaveRoom(c) {
    const r = c.room; if (!r) return;
    c.room = null; const seat = c.seat; c.seat = null;
    if (r.state === 'lobby') {
      r.players = r.players.filter(p => p !== c);
      if (!r.players.length) { this.rooms.delete(r.code); return; }
      this.sendLobby(r);   // the next player in line becomes the host
      return;
    }
    // in a match: the AI takes over this seat from the next turn on
    r.active.delete(seat); r.ended.delete(seat); r.dropped.push(seat);
    if (r.active.size === 1 && !r.rated && !r.void) this.rate(r, [...r.active][0], 'everyone else left');
    if (!r.active.size) { clearTimeout(r.deadline); this.rooms.delete(r.code); return; }
    this.progress(r); this.maybeFinish(r);
  }
  startMatch(r) {
    r.state = 'play';
    const seed = 1 + rnd(2 ** 32 - 2);
    // online matches are people only: empty seats are not filled with the computer (Elo is at stake)
    const seats = r.players.map(p => ({ name: p.name, ai: false }));
    r.players.forEach((p, i) => { p.seat = i; });
    r.active = new Set(r.players.map((p, i) => i));
    r.turn = 1; r.cmds = {}; r.ended = new Set(); r.dropped = []; r.hashes = new Map();
    r.seatUids = r.players.map(p => p.uid || null); r.rated = false; r.void = false; r.desync = false; r.reports = new Map();
    for (const p of r.players) send(p, { t: 'start', code: r.code, seed, seats, you: p.seat, opts: { mode: r.mode, per: r.per, timer: r.timer } });
    this.armDeadline(r);
    console.log(`room ${r.code}: match started with ${r.players.length} of ${r.need} players`);
  }
  armDeadline(r) {
    clearTimeout(r.deadline);
    if (r.timer) r.deadline = setTimeout(() => { for (const s of r.active) r.ended.add(s); this.maybeFinish(r); }, (r.timer + GRACE_S) * 1000);
  }
  progress(r) {
    const m = { t: 'progress', done: [...r.ended].filter(s => r.active.has(s)).length, need: r.active.size };
    for (const p of r.players) if (p.room === r) send(p, m);
  }
  maybeFinish(r) {
    if (r.state !== 'play' || ![...r.active].every(s => r.ended.has(s))) return;
    // everyone still playing resigned on the same turn: nobody wins, everyone loses Elo
    if (!r.rated && !r.void && r.active.size && [...r.active].every(s => (r.cmds[s] || []).some(c => c.t === 'resign'))) this.rate(r, -1, 'everyone resigned');
    // turn 1000 is a stalemate: everyone +10
    if (!r.rated && !r.void && r.turn >= 999) this.rate(r, 'draw', 'stalemate at turn 1000');
    const m = { t: 'turn', turn: r.turn, cmds: r.cmds, dropped: r.dropped };
    for (const p of r.players) if (p.room === r) send(p, m);
    r.turn++; r.cmds = {}; r.ended = new Set(); r.dropped = [];
    this.armDeadline(r);
  }

  // ---------------------------------------------------------------- connections
  join(ws) {
    const c = { ws, name: 'Player', pic: '', ver: '', room: null, seat: null, uid: null, seen: Date.now() };
    this.clients.add(c);
    const gone = () => { if (this.clients.delete(c)) this.leaveRoom(c); if (!this.clients.size) { clearInterval(this.sweep); this.sweep = null; } };
    c.gone = gone;
    ws.addEventListener('message', e => { c.seen = Date.now(); try { this.onMessage(c, e.data); } catch (x) { console.error('message failed', x); } });
    ws.addEventListener('close', gone); ws.addEventListener('error', gone);
    // drop connections that went silent; with nobody connected the timer stops, so the Hub can sleep for free
    if (!this.sweep) this.sweep = setInterval(() => {
      for (const k of [...this.clients]) if (Date.now() - k.seen > SILENT_MS) { try { k.ws.close(4000, 'silent'); } catch (e) { /* already closed */ } k.gone(); }
    }, 30000);
  }
  onMessage(c, data) {
    if (typeof data !== 'string' || data.length > MAX_MSG) return;
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    const who = w => { if (w && typeof w === 'object') { c.name = clean(w.name, 18) || 'Player'; c.pic = w.pic && picOk(w.pic) ? w.pic : ''; } };
    const r = c.room;
    switch (m.t) {
      case 'ping': send(c, { t: 'pong' }); break;
      case 'hello': who(m); c.ver = clean(m.ver, 20);
        // the Google sign-in token proves which account is playing
        if (typeof m.token === 'string' && m.token) this.ctx.waitUntil(verifyToken(m.token).then(uid => { c.uid = uid; }));
        break;
      case 'result': if (r && r.state === 'play' && c.seat != null) this.onResult(r, c, +m.winner); break;
      case 'list': send(c, { t: 'lobbies', list: this.openLobbies(c.ver) }); break;
      case 'host': {
        who(m.who); this.leaveRoom(c);
        const nr = { code: this.newCode(), ver: c.ver, name: clean(m.name, 28) || `${c.name}'s lobby`, mode: pick(m.mode, ['warfare', 'conquest'], 'warfare'),
          per: Math.max(10, Math.min(30, Math.round(+m.per) || 20)), need: Math.max(2, Math.min(6, (Math.round(+m.opp) || 1) + 1)),
          timer: pick(+m.timer, [0, 30, 45, 60], 45), state: 'lobby', players: [c] };
        this.rooms.set(nr.code, nr); c.room = nr; this.sendLobby(nr);
        break;
      }
      case 'join': {
        who(m.who);
        const t = this.rooms.get(clean(m.code, 4).toUpperCase());
        if (!t || t.state !== 'lobby') return send(c, { t: 'error', msg: 'That lobby is not open any more.' });
        if (t.ver !== c.ver) return send(c, { t: 'error', msg: `That lobby runs a different version of Colonio (${t.ver}). Refresh the page to update.` });
        if (t === r) return;
        if (t.players.length >= t.need) return send(c, { t: 'error', msg: 'That lobby is full.' });
        this.leaveRoom(c); t.players.push(c); c.room = t; this.sendLobby(t);   // the host starts the match (never automatic)
        break;
      }
      case 'leave': this.leaveRoom(c); break;
      case 'start': if (r && r.state === 'lobby' && r.players[0] === c && r.players.length >= 2) this.startMatch(r); break;
      case 'end': case 'resign': {
        if (!r || r.state !== 'play' || m.turn !== r.turn || !r.active.has(c.seat)) return;
        if (m.t === 'end') {
          if (r.ended.has(c.seat)) return;
          r.cmds[c.seat] = Array.isArray(m.cmds) ? m.cmds.filter(x => x && typeof x === 'object' && typeof x.t === 'string').slice(0, MAX_ORDERS) : [];
        } else (r.cmds[c.seat] = r.cmds[c.seat] || []).push({ t: 'resign' });
        r.ended.add(c.seat); this.progress(r); this.maybeFinish(r);
        break;
      }
      case 'hash': {
        // every screen reports a fingerprint after each turn; different fingerprints mean the games drifted apart
        if (!r || r.state !== 'play' || typeof m.h !== 'string') return;
        const turn = +m.turn; if (!r.hashes.has(turn)) r.hashes.set(turn, new Map());
        const hs = r.hashes.get(turn); hs.set(c.seat, m.h.slice(0, 20));
        if (hs.size >= r.active.size) {
          if (new Set(hs.values()).size > 1) { r.desync = true; console.warn(`room ${r.code}: desync on turn ${turn}`, [...hs]); for (const p of r.players) if (p.room === r) send(p, { t: 'desync', turn }); }
          r.hashes.delete(turn);
        }
        break;
      }
    }
  }
}
