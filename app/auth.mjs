import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const random = () => randomBytes(32).toString('base64url');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const getCookie = (request, name) => request.headers.cookie?.split(/;\s*/)
  .find((value) => value.startsWith(name + '='))?.slice(name.length + 1);

export function equal(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  return timingSafeEqual(Buffer.from(digest(left), 'hex'), Buffer.from(digest(right), 'hex'));
}

export function sessions(db, origin) {
  const secure = origin.startsWith('https:');
  const name = secure ? '__Host-mdob' : 'mdob';
  const get = db.prepare('SELECT * FROM sessions WHERE hash = ? AND expires > ?');
  const remove = db.prepare('DELETE FROM sessions WHERE hash = ?');
  const add = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)');
  const cleanup = db.prepare('DELETE FROM sessions WHERE expires <= ?');
  const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' };

  function read(request) {
    const token = getCookie(request, name);
    return token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? get.get(digest(token), Date.now()) : undefined;
  }

  function create(request, response, role = '') {
    const token = random();
    const previous = read(request);
    if (previous) remove.run(previous.hash);
    const maxAge = (role === 'admin' ? 8 : 1) * 3600_000;
    const session = { hash: digest(token), role, csrf: random(), expires: Date.now() + maxAge };
    cleanup.run(Date.now());
    add.run(session.hash, role, '', session.csrf, session.expires, '');
    response.cookie(name, token, { ...options, maxAge });
    return session;
  }

  return {
    read,
    ensure: (request, response) => read(request) || create(request, response),
    create,
    clear(request, response) {
      const session = read(request);
      if (session) remove.run(session.hash);
      response.clearCookie(name, options);
    },
  };
}
