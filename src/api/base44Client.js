// Versión sin Base44: los datos se guardan en este dispositivo (localStorage).
// Imita la parte del SDK de Base44 que usa la app: entities, auth.me e integrations.Core.UploadFile.

const PREFIJO = 'local_db_';
const USUARIO_KEY = 'local_usuario';
const USUARIO_BASE = { id: 'local', email: 'yo@este-dispositivo', full_name: '', role: 'user' };

const leer = (clave, defecto) => {
  try { const v = localStorage.getItem(clave); return v ? JSON.parse(v) : defecto; } catch { return defecto; }
};
const guardar = (clave, valor) => {
  try { localStorage.setItem(clave, JSON.stringify(valor)); }
  catch (e) { throw new Error('No hay espacio suficiente en este dispositivo para guardar. Prueba con imágenes más pequeñas.'); }
};

const usuario = () => ({ ...USUARIO_BASE, ...leer(USUARIO_KEY, {}) });
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const ahora = () => new Date().toISOString();

const ordenar = (filas, orden) => {
  if (!orden) return filas;
  const desc = orden.startsWith('-');
  const campo = desc ? orden.slice(1) : orden;
  return [...filas].sort((a, b) => {
    const x = a[campo], y = b[campo];
    if (x === y) return 0;
    if (x === undefined || x === null) return 1;
    if (y === undefined || y === null) return -1;
    return (x > y ? 1 : -1) * (desc ? -1 : 1);
  });
};
const coincide = (fila, consulta = {}) =>
  Object.entries(consulta).every(([k, v]) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('$in' in v) return v.$in.includes(fila[k]);
      if ('$ne' in v) return fila[k] !== v.$ne;
    }
    return fila[k] === v;
  });

const crearEntidad = (nombre) => {
  const clave = PREFIJO + nombre;
  const todas = () => leer(clave, []);
  const api = {
    async list(orden, limite, saltar = 0) {
      const filas = ordenar(todas(), orden);
      return limite ? filas.slice(saltar, saltar + limite) : filas.slice(saltar);
    },
    async filter(consulta, orden, limite, saltar = 0) {
      const filas = ordenar(todas().filter((f) => coincide(f, consulta)), orden);
      return limite ? filas.slice(saltar, saltar + limite) : filas.slice(saltar);
    },
    async get(id) {
      const fila = todas().find((f) => f.id === id);
      if (!fila) { const e = new Error('No encontrado'); e.status = 404; throw e; }
      return fila;
    },
    async create(datos) {
      const u = usuario();
      const fila = { ...datos, id: nuevoId(), created_date: ahora(), updated_date: ahora(), created_by: u.email, created_by_id: u.id };
      guardar(clave, [...todas(), fila]);
      return fila;
    },
    async bulkCreate(lista) { const out = []; for (const d of lista) out.push(await api.create(d)); return out; },
    async update(id, cambios) {
      let actualizada = null;
      const filas = todas().map((f) => (f.id === id ? (actualizada = { ...f, ...cambios, id, updated_date: ahora() }) : f));
      if (!actualizada) { const e = new Error('No encontrado'); e.status = 404; throw e; }
      guardar(clave, filas);
      return actualizada;
    },
    async delete(id) { guardar(clave, todas().filter((f) => f.id !== id)); return { id }; },
    async deleteMany(consulta) { guardar(clave, todas().filter((f) => !coincide(f, consulta))); },
    subscribe() { return () => {}; },
    schema() { return {}; },
  };
  return api;
};

const entidades = new Proxy({}, { get: (cache, nombre) => (cache[nombre] ??= crearEntidad(String(nombre))) });

// Convierte una imagen en texto (data URL) para guardarla en el dispositivo; la reduce si es grande.
const archivoADataUrl = (file) => new Promise((resolve, reject) => {
  const lector = new FileReader();
  lector.onerror = () => reject(new Error('No se pudo leer el archivo'));
  lector.onload = () => {
    const url = lector.result;
    if (!file.type?.startsWith('image/')) return resolve(url);
    const img = new Image();
    img.onload = () => {
      const max = 1200;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(url);
    img.src = url;
  };
  lector.readAsDataURL(file);
});

const sinServidor = () => Promise.reject(new Error('Esta versión funciona sin cuentas de usuario.'));

export const base44 = {
  entities: entidades,
  auth: {
    me: async () => usuario(),
    updateMe: async (datos) => { const u = { ...usuario(), ...datos }; guardar(USUARIO_KEY, u); return u; },
    isAuthenticated: async () => true,
    logout: () => {},
    redirectToLogin: () => {},
    setToken: () => {},
    loginViaEmailPassword: sinServidor, loginWithProvider: sinServidor, register: sinServidor,
    verifyOtp: sinServidor, resendOtp: sinServidor, resetPasswordRequest: sinServidor, resetPassword: sinServidor,
  },
  integrations: {
    Core: {
      UploadFile: async ({ file }) => ({ file_url: await archivoADataUrl(file) }),
    },
  },
  mcp: { getConsentInfo: sinServidor, respondToConsent: sinServidor },
};

export default base44;
