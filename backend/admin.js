'use strict';

require('dotenv').config();

const { MongoClient } = require('mongodb');

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  console.error('Falta MONGODB_URI en backend/.env');
  process.exit(1);
}

// Mismo catalogo que server.js / settingsonline.gd
const VALID_TITLES = [
  'developer', 'diamond', 'platinum', 'ultimate_user', 'dfx_user',
  'elite', 'triumphant', 'pmxchamp24', 'pmxchamp25', 'pmxchamp26',
  'regionalchamp', 'elsabanas48', 'silver', 'angel'
];
const VALID_BANNERS = [
  'sunbanner', 'dfxbanner', 'angelbanner', 'oldangelbanner',
  'triumphantbanner', 'nightbanner'
];
const DEFAULT_TITLE = 'ultimate_user';

function usage() {
  console.log([
    '',
    'Uso:  node admin.js <comando> [usuario] [id]',
    '',
    'Comandos:',
    '  make-admin <usuario>          Hace admin a una cuenta existente',
    '  remove-admin <usuario>        Le quita el admin',
    '  grant <usuario> <id>          Da un titulo o banner (detecta solo)',
    '  grant-title <usuario> <id>    Da un titulo',
    '  grant-banner <usuario> <id>   Da un banner',
    '  revoke <usuario> <id>         Quita un titulo o banner',
    '  list                          Lista usuarios y sus titulos',
    '  titles                        Muestra los ids validos',
    '',
    'Ejemplos:',
    '  node admin.js make-admin Santi',
    '  node admin.js grant Santi developer',
    '  node admin.js grant-banner Juan dfxbanner',
    '  node admin.js list',
    ''
  ].join('\n'));
}

async function main() {
  const [command, username, id] = process.argv.slice(2);

  if (!command || command === 'help' || command === '--help') {
    usage();
    return;
  }

  const client = new MongoClient(MONGODB_URI);
  await client.connect();

  const db = client.db('ultimate_dogs');
  const users = db.collection('users');

  async function findUser(name) {
    return users.findOne({ username_lower: String(name || '').trim().toLowerCase() });
  }

  try {
    if (command === 'titles') {
      console.log('Titulos validos:');
      VALID_TITLES.forEach((t) => console.log('  ' + t));
      console.log('Banners validos:');
      VALID_BANNERS.forEach((t) => console.log('  ' + t));
      return;
    }

    if (command === 'list') {
      const list = await users.find({}).sort({ username: 1 }).toArray();
      if (list.length === 0) {
        console.log('No hay usuarios todavia.');
        return;
      }
      for (const u of list) {
        const role = u.role === 'admin' ? ' [ADMIN]' : '';
        console.log(u.username + role);
        console.log('  titulos: ' + (u.titles || []).join(', ') + '  (equipado: ' + (u.equipped_title || '-') + ')');
        console.log('  banners: ' + (u.banners || []).join(', ') + '  (equipado: ' + (u.equipped_banner || '-') + ')');
      }
      return;
    }

    if (!username) {
      console.error('Falta el usuario.  Ejemplo: node admin.js grant Santi developer');
      process.exitCode = 1;
      return;
    }

    const target = await findUser(username);

    if (!target) {
      console.error('No existe el usuario "' + username + '". Registralo primero en el juego.');
      process.exitCode = 1;
      return;
    }

    if (command === 'make-admin') {
      await users.updateOne({ _id: target._id }, { $set: { role: 'admin' } });
      console.log(target.username + ' ahora es ADMIN.');
      return;
    }

    if (command === 'remove-admin') {
      await users.updateOne({ _id: target._id }, { $set: { role: 'player' } });
      console.log('A ' + target.username + ' se le quito el admin.');
      return;
    }

    if (command === 'grant' || command === 'grant-title' || command === 'grant-banner') {
      if (!id) {
        console.error('Falta el id.  Ejemplo: node admin.js grant ' + target.username + ' developer');
        process.exitCode = 1;
        return;
      }

      const isTitle = VALID_TITLES.includes(id);
      const isBanner = VALID_BANNERS.includes(id);

      let kind = null;
      if (command === 'grant-title') kind = 'title';
      if (command === 'grant-banner') kind = 'banner';
      if (kind === null) {
        if (isTitle) kind = 'title';
        else if (isBanner) kind = 'banner';
      }

      if (kind === 'title' && !isTitle) {
        console.error('Titulo no valido: ' + id + '.  Ver ids con: node admin.js titles');
        process.exitCode = 1;
        return;
      }
      if (kind === 'banner' && !isBanner) {
        console.error('Banner no valido: ' + id + '.  Ver ids con: node admin.js titles');
        process.exitCode = 1;
        return;
      }
      if (kind === null) {
        console.error('Id no reconocido: ' + id + '.  Ver ids con: node admin.js titles');
        process.exitCode = 1;
        return;
      }

      const field = kind === 'title' ? 'titles' : 'banners';
      const current = Array.isArray(target[field]) ? target[field] : [];

      if (current.includes(id)) {
        console.log(target.username + ' ya tiene ' + kind + ' "' + id + '".');
        return;
      }

      await users.updateOne({ _id: target._id }, { $addToSet: { [field]: id } });
      console.log('Listo: ' + target.username + ' recibio ' + kind + ' "' + id + '".');
      console.log('La proxima vez que inicie sesion lo va a ver en su inventario.');
      return;
    }

    if (command === 'revoke') {
      if (!id) {
        console.error('Falta el id.  Ejemplo: node admin.js revoke ' + target.username + ' developer');
        process.exitCode = 1;
        return;
      }

      if (id === DEFAULT_TITLE) {
        console.error('No se puede quitar el titulo por defecto (' + DEFAULT_TITLE + ').');
        process.exitCode = 1;
        return;
      }

      const items = Array.isArray(target.titles) ? target.titles : [];
      const grantingTitle = items.includes(id) || VALID_TITLES.includes(id);
      const field = grantingTitle ? 'titles' : 'banners';
      const equipField = grantingTitle ? 'equipped_title' : 'equipped_banner';

      await users.updateOne({ _id: target._id }, { $pull: { [field]: id } });

      const fresh = await users.findOne({ _id: target._id });
      if (fresh && fresh[equipField] === id) {
        const rest = Array.isArray(fresh[field]) ? fresh[field] : [];
        const fallback = grantingTitle ? (rest[0] || DEFAULT_TITLE) : (rest[0] || '');
        await users.updateOne({ _id: fresh._id }, { $set: { [equipField]: fallback } });
      }

      console.log('Quitado ' + id + ' a ' + target.username + '.');
      return;
    }

    console.error('Comando no reconocido: ' + command);
    usage();
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
