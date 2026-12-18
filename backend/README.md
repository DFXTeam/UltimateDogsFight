# Backend de cuentas — Ultimate Dogs Fight

Este servidor chico (Node.js) es el que habla con tu MongoDB. El juego
nunca se conecta directo a Mongo: habla con este servidor por HTTP, y el
servidor guarda las cuentas (contraseñas hasheadas), títulos y banners.

## Lo que tenés que hacer vos (una sola vez)

### 1. Instalar Node.js
Descargá e instalá la versión LTS desde https://nodejs.org
(verificá con `node --version` en una consola).

### 2. Crear el archivo `.env` con tus datos de Mongo
Dentro de esta carpeta (`backend/`):
- Copiá `.env.example` y renombralo a `.env`
- Completá:
  - `MONGODB_URI`: tu cadena de conexión de MongoDB. Ej:
    `mongodb+srv://usuario:contrasena@cluster0.xxxxx.mongodb.net/ultimate_dogs`
    (la sacás de MongoDB Atlas → Connect → Drivers, o es tu Mongo local)
  - `JWT_SECRET`: inventate una clave larga y secreta (firmas las sesiones)
  - `PORT`: dejá `3000` salvo que quieras otro

> ⚠️ El archivo `.env` tiene tu contraseña de Mongo: **no lo compartas ni
> lo subas a ningún repo.**

### 3. Instalar dependencias y arrancar (cada vez que quieras jugar online)
En una consola dentro de `backend/`:

```
npm install
npm start
```

Deberías ver:
```
MongoDB conectado. Base: ultimate_dogs / coleccion: users
Servidor de cuentas en http://localhost:3000
```

Dejalo corriendo mientras jugás. Si lo cerrás, el juego muestra
"Sin conexion con el servidor" al intentar iniciar sesión.

### 4. (Solo si el servidor no está en tu PC) Apuntar el juego a otra URL
Si el backend corre en otra máquina/red:
- Project Settings → `ultimate_dogs/auth_server_url` = `http://TU-IP:3000`
- o en el código: `AuthManager.SERVER_URL = "http://TU-IP:3000"`

## Endpoints

| Ruta | Método | Qué hace |
|---|---|---|
| `/register` | POST `{username, password}` | Crea la cuenta (empieza con el título `ultimate_user`) |
| `/login` | POST `{username, password}` | Inicia sesión, devuelve token + inventario |
| `/me` | GET (con token) | Valida la sesión guardada y devuelve la cuenta |
| `/inventory` | POST (con token) `{titles, equipped_title, banners, equipped_banner}` | Guarda títulos/banners de la cuenta |
| `/health` | GET | `{ok: true}` — para probar que responde |
| `/admin/grant` | POST (admin) `{username, kind, id}` | Da un título/banner a otro usuario |
| `/admin/revoke` | POST (admin) `{username, kind, id}` | Quita un título/banner |
| `/admin/users` | GET (admin) | Lista usuarios con sus títulos/banners |

## Dar títulos a otros usuarios (admin)

Hay **dos caminos**. Ambos necesitan permisos de admin en *al menos* uno
de estos dos sentidos:

- La cuenta que da el título tiene `role: "admin"` (hecha con
  `node admin.js make-admin <usuario>`), **o**
- Se usa la clave `ADMIN_SECRET` del `.env` (header `X-Admin-Secret`).

### Camino A — consola (lo más simple, sin abrir el juego)

En la carpeta `backend/`:

```
node admin.js make-admin TU_USUARIO_DEL_JUEGO     # una sola vez: vos sos admin
node admin.js titles                              # ver los ids validos
node admin.js list                                # ver usuarios y sus titulos
node admin.js grant OTRO_USUARIO developer        # da un titulo (o banner)
node admin.js grant-banner OTRO_USUARIO dfxbanner # da un banner
node admin.js revoke OTRO_USUARIO developer       # quita un titulo
```

El usuario ve el título la próxima vez que inicie sesión (o al reentrar
al Online, donde la cuenta manda sobre el guardado local).

**IDs de títulos:** `developer`, `diamond`, `platinum`, `ultimate_user`
(por defecto, no se quita), `dfx_user`, `elite`, `triumphant`,
`pmxchamp24`, `pmxchamp25`, `pmxchamp26`, `regionalchamp`, `elsabanas48`,
`silver`, `angel`.
**IDs de banners:** `sunbanner`, `dfxbanner`, `angelbanner`,
`oldangelbanner`, `triumphantbanner`, `nightbanner`.

> Para agregar un título nuevo: primero agregalo a `title_database` en
> `settingsonline.gd` (así el juego sabe mostrarlo) **y** a la lista
> `VALID_TITLES` de `server.js` y `admin.js` (así el servidor lo acepta).

### Camino B — desde el juego (cuenta admin)

Si tu cuenta tiene rol admin, en Godot:

```gdscript
AuthManager.grant_item("OtroUsuario", "title", "developer")   # o "banner" / ""
AuthManager.revoke_item("OtroUsuario", "title", "developer")
```

Escuchá `AuthManager.admin_granted` / `AuthManager.admin_failed` para
confirmar. El servidor valida siempre: una cuenta no-admin recibe 403.

Ejemplo de respuesta de login/registro:
```json
{
  "id": "665f...",
  "username": "Juan",
  "token": "eyJ...",
  "titles": ["ultimate_user"],
  "equipped_title": "ultimate_user",
  "banners": [],
  "equipped_banner": ""
}
```

## En MongoDB Atlas (si usás Atlas)

1. Creá el cluster (gratis alcanza).
2. Database Access → creá un usuario de base de datos (usuario + contraseña).
3. Network Access → **Allow Access from Anywhere** (`0.0.0.0/0`) durante
   el desarrollo, o la IP de donde corre el servidor.
4. Connect → Drivers → copiá la cadena a tu `.env`.

La base `ultimate_dogs` y la colección `users` se crean solas al primer
registro.
