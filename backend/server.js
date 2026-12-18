'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { MongoClient } = require('mongodb');

const PORT = parseInt(process.env.PORT || '3000', 10);
const MONGODB_URI = process.env.MONGODB_URI;
const JWT_SECRET = process.env.JWT_SECRET;

if (!MONGODB_URI) {
  console.error('Falta MONGODB_URI. Copia .env.example como .env y pone tu cadena de Mongo.');
  process.exit(1);
}

if (!JWT_SECRET) {
  console.error('Falta JWT_SECRET. Copia .env.example como .env y pon un secreto.');
  process.exit(1);
}

const DEFAULT_TITLE = 'ultimate_user';
const ADMIN_SECRET = process.env.ADMIN_SECRET || '';

// Catalogo curado de titulos/banners que el servidor acepta dar/quitar.
// (Coincide con title_database / banner_database de settingsonline.gd)
const VALID_TITLES = [
  'developer', 'diamond', 'platinum', 'ultimate_user', 'dfx_user',
  'elite', 'triumphant', 'pmxchamp24', 'pmxchamp25', 'pmxchamp26',
  'regionalchamp', 'elsabanas48', 'silver', 'angel'
];
const VALID_BANNERS = [
  'sunbanner', 'dfxbanner', 'angelbanner', 'oldangelbanner',
  'triumphantbanner', 'nightbanner'
];

let users; // coleccion "users" de Mongo
let catalog; // coleccion "catalog" (titulos/banners custom)

async function isValidTitle(id) {
  if (VALID_TITLES.includes(id)) return true;
  const doc = await catalog.findOne({ kind: 'title', id: id });
  return !!doc;
}

async function isValidBanner(id) {
  if (VALID_BANNERS.includes(id)) return true;
  const doc = await catalog.findOne({ kind: 'banner', id: id });
  return !!doc;
}

async function connectMongo() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();

  const db = client.db('ultimate_dogs');
  users = db.collection('users');
  catalog = db.collection('catalog');

  // Un usuario por nombre (sin distinguir mayusculas).
  await users.createIndex({ username_lower: 1 }, { unique: true });
  await catalog.createIndex({ kind: 1, id: 1 }, { unique: true });

  console.log('MongoDB conectado. Base: ultimate_dogs / coleccion: users + catalog');
}

const app = express();
app.use(cors());
app.use(express.json());

// =====================
// ROOMS (directorio simple en memoria para matchmaking)
// =====================
// No usa Mongo: solo mantiene salas vivas por unos segundos.
// El host hace heartbeat; los clientes consultan la lista.
const ROOMS_TTL_MS = 15000;
const rooms = new Map(); // code -> room

function cleanRoomCode(value) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function cleanRoomName(value) {
  return String(value || 'Jugador').trim().slice(0, 24) || 'Jugador';
}

function pruneRooms() {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (!room || (now - room.ts) > ROOMS_TTL_MS) {
      rooms.delete(code);
    }
  }
}

function publicRoom(room) {
  return {
    code: room.code,
    name: room.name,
    port: room.port,
    players: room.players,
    address: room.address || '',
    ts: room.ts
  };
}

function publicUser(doc) {
  return {
    id: String(doc._id),
    username: doc.username,
    token: undefined, // se agregan en cada respuesta cuando hace falta
    role: doc.role === 'admin' ? 'admin' : 'player',
    titles: Array.isArray(doc.titles) ? doc.titles : [],
    equipped_title: doc.equipped_title || '',
    banners: Array.isArray(doc.banners) ? doc.banners : [],
    equipped_banner: doc.equipped_banner || ''
  };
}

function signToken(doc) {
  return jwt.sign(
    { sub: String(doc._id), username: doc.username },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
}

function sendUser(res, doc, status) {
  const out = publicUser(doc);
  out.token = signToken(doc);
  res.status(status || 200).json(out);
}

// --- Middleware: exige sesion (header Authorization: Bearer <token>) ---
async function auth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (!token) {
    return res.status(401).json({ error: 'Sesion requerida.' });
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (e) {
    return res.status(401).json({ error: 'Sesion vencida. Inicia sesion de nuevo.' });
  }

  const { ObjectId } = require('mongodb');
  let doc = null;

  try {
    doc = await users.findOne({ _id: new ObjectId(payload.sub) });
  } catch (e) {
    doc = null;
  }

  if (!doc) {
    return res.status(401).json({ error: 'Cuenta no encontrada.' });
  }

  req.user = doc;
  next();
}

// --- Registro ---
app.post('/register', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (username.length < 3) {
    return res.status(400).json({ error: 'El nombre debe tener al menos 3 caracteres.' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'La contrasena debe tener al menos 6 caracteres.' });
  }

  const existing = await users.findOne({ username_lower: username.toLowerCase() });

  if (existing) {
    return res.status(409).json({ error: 'Ese nombre ya esta en uso.' });
  }

  const hash = await bcrypt.hash(password, 10);

  const doc = {
    username: username,
    username_lower: username.toLowerCase(),
    password_hash: hash,
    role: 'player',
    titles: [DEFAULT_TITLE],
    equipped_title: DEFAULT_TITLE,
    banners: [],
    equipped_banner: '',
    created_at: new Date()
  };

  const result = await users.insertOne(doc);
  doc._id = result.insertedId;

  sendUser(res, doc, 200);
});

// --- Inicio de sesion ---
app.post('/login', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  const doc = await users.findOne({ username_lower: username.toLowerCase() });

  if (!doc) {
    return res.status(401).json({ error: 'Usuario o contrasena incorrectos.' });
  }

  const ok = await bcrypt.compare(password, doc.password_hash);

  if (!ok) {
    return res.status(401).json({ error: 'Usuario o contrasena incorrectos.' });
  }

  sendUser(res, doc, 200);
});

// --- Mi cuenta (valida la sesion guardada) ---
app.get('/me', auth, async (req, res) => {
  sendUser(res, req.user, 200);
});

// --- Guardar titulos / banners de la cuenta ---
app.post('/inventory', auth, async (req, res) => {
  const body = req.body || {};

  const titles = Array.isArray(body.titles)
    ? Array.from(new Set(body.titles.map(String)))
    : req.user.titles;

  const banners = Array.isArray(body.banners)
    ? Array.from(new Set(body.banners.map(String)))
    : req.user.banners;

  const equippedTitle = String(body.equipped_title || '');
  const equippedBanner = String(body.equipped_banner || '');

  const update = {
    titles: titles,
    banners: banners,
    equipped_title: titles.includes(equippedTitle) ? equippedTitle : (titles[0] || DEFAULT_TITLE),
    equipped_banner: banners.includes(equippedBanner) ? equippedBanner : (banners[0] || '')
  };

  await users.updateOne({ _id: req.user._id }, { $set: update });

  const fresh = await users.findOne({ _id: req.user._id });
  sendUser(res, fresh, 200);
});

// --- Salud del servicio ---
app.get('/health', (req, res) => {
  res.json({ ok: true, mongo: Boolean(users) });
});

// ---- Rooms ----
app.post('/rooms/announce', (req, res) => {
  const code = cleanRoomCode(req.body && req.body.code);
  const name = cleanRoomName(req.body && req.body.name);
  const port = parseInt((req.body && req.body.port) || 8911, 10);
  const players = Math.max(1, Math.min(2, parseInt((req.body && req.body.players) || 1, 10)));
  const address = String((req.body && req.body.address) || '').trim().slice(0, 80);

  if (code.length !== 6) {
    return res.status(400).json({ ok: false, error: 'Codigo de sala invalido.' });
  }

  pruneRooms();
  rooms.set(code, {
    code,
    name,
    port: Number.isFinite(port) ? port : 8911,
    players,
    address,
    ts: Date.now()
  });

  return res.json({ ok: true });
});

app.get('/rooms', (_req, res) => {
  pruneRooms();
  const list = Array.from(rooms.values())
    .sort((a, b) => b.ts - a.ts)
    .map(publicRoom);
  res.json({ ok: true, rooms: list });
});

app.post('/rooms/close', (req, res) => {
  const code = cleanRoomCode(req.body && req.body.code);
  if (code) {
    rooms.delete(code);
  }
  res.json({ ok: true });
});

// ============================================================
//  ADMINISTRACION: dar/quitar titulos y banners a otros usuarios
// ============================================================
// Autorizacion (cualquiera de las dos):
//   a) Header "X-Admin-Secret: <ADMIN_SECRET>" (la clave del .env), o
//   b) Sesion iniciada con cuenta role="admin" (Authorization: Bearer).

function isAdmin(req) {
  const secret = req.headers['x-admin-secret'] || '';
  if (ADMIN_SECRET && secret === ADMIN_SECRET) {
    return true;
  }
  return Boolean(req.user && req.user.role === 'admin');
}

async function requireAdmin(req, res) {
  if (isAdmin(req)) {
    return true;
  }

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (!token) {
    res.status(401).json({ error: 'Se requiere clave admin o sesion admin.' });
    return false;
  }

  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (e) {
    res.status(401).json({ error: 'Sesion vencida. Inicia sesion de nuevo.' });
    return false;
  }

  const { ObjectId } = require('mongodb');
  let doc = null;
  try {
    doc = await users.findOne({ _id: new ObjectId(payload.sub) });
  } catch (e) {
    doc = null;
  }

  if (!doc || doc.role !== 'admin') {
    res.status(403).json({ error: 'Tu cuenta no tiene permisos de admin.' });
    return false;
  }

  req.user = doc;
  return true;
}

async function findUserByName(name) {
  const uname = String(name || '').trim().toLowerCase();
  if (!uname) return null;
  return users.findOne({ username_lower: uname });
}

// Lista de usuarios (solo admin).
app.get('/admin/users', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;

  const list = await users
    .find({}, { projection: { password_hash: 0, username_lower: 0 } })
    .sort({ username: 1 })
    .toArray();

  res.json({
    ok: true,
    users: list.map((u) => ({
      username: u.username,
      role: u.role === 'admin' ? 'admin' : 'player',
      titles: Array.isArray(u.titles) ? u.titles : [],
      equipped_title: u.equipped_title || '',
      banners: Array.isArray(u.banners) ? u.banners : [],
      equipped_banner: u.equipped_banner || ''
    }))
  });
});

// Registrar/publicar un titulo custom (lo guarda en catalogo y lo hace valido).
// {id, name, color, glow}
app.post('/admin/register-title', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;

  const id = String(req.body.id || '').trim();
  const name = String(req.body.name || '').trim();
  const color = String(req.body.color || '#ffffff').trim();
  const glow = String(req.body.glow || '#000000').trim();

  if (!id || !/^[a-z0-9_]+$/.test(id)) {
    return res.status(400).json({ error: 'Id invalido (usa a-z 0-9 _).' });
  }
  if (!name) {
    return res.status(400).json({ error: 'Falta name.' });
  }

  await catalog.updateOne(
    { kind: 'title', id: id },
    { $set: { kind: 'title', id: id, name: name, color: color, glow: glow, updated_at: new Date() }, $setOnInsert: { created_at: new Date() } },
    { upsert: true }
  );

  res.json({ ok: true, title: { id, name, color, glow } });
});

// Registrar titulo Y darlo a un usuario en una sola llamada (rapido).
// {username, id, name, color, glow}
app.post('/admin/register-and-grant', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;

  const username = String(req.body.username || '');
  const id = String(req.body.id || '').trim();
  const name = String(req.body.name || '').trim();
  const color = String(req.body.color || '#ffffff').trim();
  const glow = String(req.body.glow || '#000000').trim();

  if (!id || !/^[a-z0-9_]+$/.test(id)) {
    return res.status(400).json({ error: 'Id invalido (usa a-z 0-9 _).' });
  }
  if (!name) {
    return res.status(400).json({ error: 'Falta name.' });
  }

  const target = await findUserByName(username);
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  await catalog.updateOne(
    { kind: 'title', id: id },
    { $set: { kind: 'title', id: id, name: name, color: color, glow: glow, updated_at: new Date() }, $setOnInsert: { created_at: new Date() } },
    { upsert: true }
  );

  const current = Array.isArray(target.titles) ? target.titles : [];
  if (!current.includes(id)) {
    await users.updateOne({ _id: target._id }, { $addToSet: { titles: id } });
  }

  const fresh = await users.findOne({ _id: target._id });
  res.json({ ok: true, username: fresh.username, kind: 'title', id: id, user: publicUser(fresh) });
});

// Listar titulos custom del catalogo.
app.get('/admin/catalog', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;
  const list = await catalog.find({}).sort({ id: 1 }).toArray();
  res.json({ ok: true, items: list.map((d) => ({ kind: d.kind, id: d.id, name: d.name || '', color: d.color || '', glow: d.glow || '' })) });
});

// Dar un titulo o banner a un usuario:  {username, kind:"title"|"banner", id}
// kind opcional: si se omite, se busca en ambos catalogos.
app.post('/admin/grant', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;

  const username = String(req.body.username || '');
  const id = String(req.body.id || '').trim();
  const kind = String(req.body.kind || '').trim().toLowerCase();

  if (!id) {
    return res.status(400).json({ error: 'Falta id (titulo/banner).' });
  }

  const target = await findUserByName(username);
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  const titleValid = await isValidTitle(id);
  const bannerValid = await isValidBanner(id);
  const isTitle = titleValid;
  const isBanner = bannerValid;

  if (kind === 'title' && !isTitle) {
    return res.status(400).json({ error: 'Titulo no valido: ' + id + ' (registralo primero con /admin/register-title).' });
  }
  if (kind === 'banner' && !isBanner) {
    return res.status(400).json({ error: 'Banner no valido: ' + id });
  }
  if (kind !== 'title' && kind !== 'banner' && !isTitle && !isBanner) {
    return res.status(400).json({ error: 'Id no valido: ' + id });
  }

  const grantingTitle = kind === 'title' || (kind !== 'banner' && isTitle);
  const grantedKind = grantingTitle ? 'title' : 'banner';

  const field = grantingTitle ? 'titles' : 'banners';
  const current = Array.isArray(target[field]) ? target[field] : [];

  if (!current.includes(id)) {
    await users.updateOne(
      { _id: target._id },
      { $addToSet: { [field]: id } }
    );
  }

  const fresh = await users.findOne({ _id: target._id });
  res.json({ ok: true, username: fresh.username, kind: grantedKind, id: id, user: publicUser(fresh) });
});

// Quitar un titulo o banner a un usuario.
app.post('/admin/revoke', async (req, res) => {
  if (!(await requireAdmin(req, res))) return;

  const username = String(req.body.username || '');
  const id = String(req.body.id || '').trim();
  const kind = String(req.body.kind || '').trim().toLowerCase();

  if (!id) {
    return res.status(400).json({ error: 'Falta id (titulo/banner).' });
  }

  const target = await findUserByName(username);
  if (!target) {
    return res.status(404).json({ error: 'Usuario no encontrado.' });
  }

  if (id === DEFAULT_TITLE) {
    return res.status(400).json({ error: 'No se puede quitar el titulo por defecto.' });
  }

  const items = Array.isArray(target.titles) ? target.titles : [];
  const isTitle = items.includes(id) || VALID_TITLES.includes(id);
  const grantingTitle = kind === 'title' || (kind !== 'banner' && isTitle);
  const field = grantingTitle ? 'titles' : 'banners';
  const equipField = grantingTitle ? 'equipped_title' : 'equipped_banner';

  await users.updateOne({ _id: target._id }, { $pull: { [field]: id } });

  const fresh = await users.findOne({ _id: target._id });
  if (fresh[equipField] === id) {
    const rest = Array.isArray(fresh[field]) ? fresh[field] : [];
    const fallback = grantingTitle ? (rest[0] || DEFAULT_TITLE) : (rest[0] || '');
    await users.updateOne({ _id: fresh._id }, { $set: { [equipField]: fallback } });
  }

  const updated = await users.findOne({ _id: target._id });
  res.json({
    ok: true,
    username: updated.username,
    kind: grantingTitle ? 'title' : 'banner',
    id: id,
    user: publicUser(updated)
  });
});

connectMongo()
  .then(() => {
    app.listen(PORT, () => {
      console.log('Servidor de cuentas en http://localhost:' + PORT);
      console.log('Endpoints: POST /register  POST /login  GET /me  POST /inventory  GET /health');
    });
  })
  .catch((err) => {
    console.error('No se pudo conectar a MongoDB:', err.message);
    process.exit(1);
  });
