import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdirSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { dataDir, editorialGroups, groups, insertPost, legacySite, openStore, original, publicPosts, seed, transaction } from './storage.mjs';
import { equal, sessions } from './auth.mjs';
import { challengeHost, containsReviewLink, reviewChallenge, reviewRateStore, validReviewPassword } from './review-protection.mjs';
import { checkPassword, hashPattern, makeHash } from './password.mjs';
import { adminList, adminLogin, editor, esc, pager, photos, postPage, postUrl, publicBoard, publicPage, reviewEditor, simplePage } from './views.mjs';

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const origin = new URL(process.env.PUBLIC_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:' + port).origin;
const isHTTPS = origin.startsWith('https:');
const adminHash = process.env.ADMIN_PASSWORD_HASH;
const adminEnabled = hashPattern.test(adminHash || '');
if (process.env.NODE_ENV === 'production' && (!isHTTPS || !adminEnabled)) {
  throw new Error('In production, configure an HTTPS PUBLIC_ORIGIN and a valid ADMIN_PASSWORD_HASH.');
}
const booking = process.env.NAVER_BOOKING_URL ? new URL(process.env.NAVER_BOOKING_URL) : null;
if (booking && (booking.protocol !== 'https:' || !['booking.naver.com', 'm.booking.naver.com', 'map.naver.com', 'm.place.naver.com', 'naver.me'].includes(booking.hostname) || booking.username || booking.password)) {
  throw new Error('NAVER_BOOKING_URL must use an official HTTPS Naver hostname.');
}

const db = openStore();
seed(db);
const auth = sessions(db, origin);
const postingRate = reviewRateStore(db);
const turnstile = reviewChallenge(origin);
const uploads = join(dataDir, 'uploads');
mkdirSync(uploads, { recursive: true, mode: 0o700 });
sharp.concurrency(1);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 8, fields: 205, fieldSize: 64 * 1024, parts: 213 },
}).array('photos', 8);

const app = express();
const proxyHops = Number(process.env.TRUST_PROXY || 0);
if (proxyHops > 0) app.set('trust proxy', proxyHops);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", ...(turnstile ? [challengeHost] : [])],
      frameSrc: turnstile ? [challengeHost] : ["'none'"], styleSrc: ["'self'"],
      imgSrc: ["'self'"], frameAncestors: ["'none'"], objectSrc: ["'none'"],
      formAction: ["'self'"], upgradeInsecureRequests: isHTTPS ? [] : null,
    },
  },
  strictTransportSecurity: isHTTPS ? undefined : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
app.use((_req, res, next) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.use(express.urlencoded({ extended: false, limit: '64kb', parameterLimit: 32 }));
app.use((req, res, next) => {
  if (req.method === 'POST' && req.get('origin') && req.get('origin') !== origin) {
    return fail(res, 403, '이 페이지에서 다시 요청해 주세요.');
  }
  next();
});

const noStore = (res) => res.set('Cache-Control', 'no-store');
const throttle = (limit, windowMs) => rateLimit({
  limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => fail(res, 429, '요청이 많습니다. 잠시 뒤 다시 시도해 주세요.'),
});
const loginLimit = throttle(8, 15 * 60_000);
const reviewSubmitLimit = throttle(12, 60_000);
const reviewPasswordLimit = throttle(8, 15 * 60_000);
const adminUploadLimit = throttle(20, 60_000);
const pageSize = 18;
const pageNumber = (query) => Math.min(10000, Math.max(1, Number.parseInt(query, 10) || 1));
const getPost = db.prepare('SELECT * FROM posts WHERE id = ?');
const getReviewPassword = db.prepare('SELECT password_hash FROM review_passwords WHERE post_id = ?');
const saveReviewPassword = db.prepare('INSERT INTO review_passwords (post_id, password_hash) VALUES (?, ?)');
const str = (value) => typeof value === 'string' ? value.trim() : '';
const values = (value) => Array.isArray(value) ? value : value === undefined ? [] : [value];

function fail(res, status, message) {
  return res.status(status).send(simplePage(status === 404 ? '페이지를 찾을 수 없습니다' : '요청을 처리할 수 없습니다',
    `<p>${esc(message)}</p><p><a class="text-link" href="/">홈으로</a></p>`, { noindex: true }));
}

function requireAdmin(req, res, next) {
  noStore(res);
  req.session = auth.read(req);
  if (req.session?.role !== 'admin') return req.method === 'GET' ? res.redirect('/admin') : fail(res, 403, '관리자 로그인이 필요합니다.');
  next();
}

function requireCsrf(req, res, next) {
  req.session ||= auth.read(req);
  if (!req.session || !equal(req.body?.csrf, req.session.csrf)) return fail(res, 403, '페이지를 새로고침한 뒤 다시 시도해 주세요.');
  next();
}

function editorKind(value) {
  return editorialGroups.includes(value) ? value : undefined;
}

function renderList(req, res, base, kind) {
  const page = pageNumber(req.query.page);
  const entries = publicPosts(db, kind, pageSize + 1, (page - 1) * pageSize);
  res.send(publicPage({ base, list: entries.slice(0, pageSize), booking: booking?.href,
    navigation: pager(req.path, page, entries.length > pageSize) }));
}

app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
app.get('/', (_req, res) => res.send(publicPage({
  base: 'index', rooms: publicPosts(db, 'room', 6), facilities: publicPosts(db, 'facility', 3),
  gallery: publicPosts(db, 'gallery', 6), notices: publicPosts(db, 'notice', 3), booking: booking?.href,
})));
app.get('/index.html', (_req, res) => res.redirect(301, '/'));
app.get(['/rooms', '/rooms/'], (_req, res) => res.redirect(301, '/rooms/index.html'));
app.get('/rooms/index.html', (req, res) => renderList(req, res, 'rooms/index', 'room'));
app.get('/facilities.html', (req, res) => renderList(req, res, 'facilities', 'facility'));
app.get('/gallery.html', (req, res) => renderList(req, res, 'gallery', 'gallery'));
app.get('/guide.html', (req, res) => renderList(req, res, 'guide', 'rate'));
app.get('/location.html', (_req, res) => res.send(publicPage({ base: 'location' })));

app.get(['/notices', '/reviews', '/about', '/travel'], (req, res) => {
  const kind = { '/reviews': 'review', '/notices': 'notice', '/about': 'about', '/travel': 'travel' }[req.path.replace(/\/$/, '')];
  const page = pageNumber(req.query.page);
  const entries = publicPosts(db, kind, pageSize + 1, (page - 1) * pageSize);
  const options = {};
  if (kind === 'review') {
    noStore(res);
    const status = str(req.query.message);
    options.message = status === 'posted' ? '후기를 등록했습니다.' : status === 'deleted' ? '후기를 삭제했습니다.' : '';
  }
  res.send(publicBoard(kind, entries.slice(0, pageSize), pager('/' + req.path.split('/')[1], page, entries.length > pageSize), options));
});

app.get('/rooms/:id.html', (req, res) => {
  const post = getPost.get(req.params.id);
  if (post?.kind !== 'room' || post.removed) return fail(res, 404, '객실 정보를 찾을 수 없습니다.');
  res.send(postPage(post));
});
app.get('/posts/:id', (req, res) => {
  const post = getPost.get(req.params.id);
  if (!post || post.removed) return fail(res, 404, '글을 찾을 수 없습니다.');
  if (post.kind === 'room') return res.redirect(301, postUrl(post));
  if (post.kind === 'review') noStore(res);
  res.send(postPage(post, {
    canManage: post.kind === 'review' && Boolean(getReviewPassword.get(post.id)),
    message: post.kind === 'review' && req.query.message === 'edited' ? '후기를 수정했습니다.' : '',
  }));
});
app.get('/privacy', (_req, res) => res.send(simplePage('개인정보 안내', `
  <div class="post-stack"><article class="guide-card">
  <h2>후기 서비스</h2>
  <p>닉네임과 후기, 작성 시간을 저장합니다. 후기 비밀번호는 원문을 저장하지 않습니다.
  닉네임과 후기는 공개되므로 연락처나 다른 사람의 개인정보는 입력하지 말아 주세요.</p>
  <p>광고와 반복 등록을 막기 위해 접속 IP를 변환한 값을 10분 제한에 사용하고, 만료된 기록은 정리합니다.
  요청 보호에 세션 쿠키를 사용합니다.</p>
  ${turnstile ? '<p>후기 등록 시 자동 입력을 방지하기 위해 Cloudflare Turnstile을 사용합니다. <a class="text-link" href="https://www.cloudflare.com/turnstile-privacy-policy/">Cloudflare의 처리 안내</a></p>' : ''}
  <h2>후기 삭제와 문의</h2>
  <p>글 비밀번호로 상세 페이지에서 후기를 수정하거나 삭제할 수 있습니다.
  이 방법으로 처리하기 어려운 후기는 <a class="text-link" href="tel:${legacySite.phone}">펜션 문의 전화</a>로 문의해 주세요.
  이전 백업은 설정된 보관 기간이 지나면 만료됩니다.</p>
  </article></div>`)));

app.post('/logout', requireCsrf, (req, res) => {
  noStore(res);
  auth.clear(req, res);
  res.redirect(303, '/admin');
});

const reviewFields = (body) => Object.fromEntries(['author', 'title', 'body'].map((key) => [key, str(body[key])]));

function reviewTextError({ author, title, body }) {
  if (!author || !title || !body || author.length > 30 || title.length > 100 || body.length > 3000) {
    return '닉네임, 제목과 후기 내용을 확인해 주세요.';
  }
  return containsReviewLink(author, title, body) ? '후기에는 웹사이트 주소를 넣을 수 없습니다.' : '';
}

function cooldownResponse(res, remaining, render) {
  const seconds = Math.ceil(remaining / 1000);
  res.set('Retry-After', String(seconds));
  return render(429, `같은 인터넷 연결에서는 10분에 후기 한 건을 등록할 수 있습니다. 약 ${Math.ceil(seconds / 60)}분 뒤 다시 시도해 주세요.`);
}

app.get('/reviews/new', (req, res) => {
  noStore(res);
  res.send(reviewEditor({ session: auth.ensure(req, res), siteKey: turnstile?.siteKey }));
});

app.post('/reviews', reviewSubmitLimit, requireCsrf, async (req, res) => {
  noStore(res);
  const fields = reviewFields(req.body);
  const render = (status, feedback) => res.status(status).send(
    reviewEditor({ session: req.session, fields, feedback, siteKey: turnstile?.siteKey }),
  );
  if (req.body.company_website !== undefined && req.body.company_website !== '') {
    return render(422, '후기를 등록할 수 없습니다. 입력값을 확인해 주세요.');
  }
  const invalid = reviewTextError(fields);
  if (invalid) return render(422, invalid);
  if (!validReviewPassword(req.body.password)) return render(422, '글 비밀번호는 8자 이상으로 설정해 주세요.');

  const ipKey = postingRate.ipKey(req.ip || req.socket.remoteAddress || 'unknown');
  const waiting = postingRate.remaining(ipKey, Date.now());
  if (waiting) return cooldownResponse(res, waiting, render);
  if (turnstile) {
    let valid;
    try {
      valid = await turnstile.verify(req.body['cf-turnstile-response']);
    } catch (error) {
      console.warn('Turnstile verification unavailable:', error.name);
      return render(503, '자동 입력 방지 확인이 지연되고 있습니다. 잠시 뒤 다시 시도해 주세요.');
    }
    if (!valid) return render(422, '자동 입력 방지 확인을 다시 완료해 주세요.');
  }

  const passwordHash = await makeHash(req.body.password);
  const remaining = transaction(db, () => {
    const now = Date.now();
    const waiting = postingRate.remaining(ipKey, now);
    if (waiting) return waiting;
    const id = randomUUID();
    insertPost(db, { ...fields, id, kind: 'review', createdAt: new Date(now).toISOString() });
    saveReviewPassword.run(id, passwordHash);
    postingRate.record(ipKey, now);
    return 0;
  });
  if (remaining) return cooldownResponse(res, remaining, render);
  res.redirect(303, '/reviews?message=posted');
});

const updateReview = db.prepare(`UPDATE posts SET author = ?, title = ?, body = ?, updated_at = ?
  WHERE id = ? AND kind = 'review' AND removed = 0 AND updated_at = ?`);
const deleteReview = db.prepare("DELETE FROM posts WHERE id = ? AND kind = 'review' AND removed = 0");

app.get(['/reviews/:id/edit', '/reviews/:id/delete'], (req, res) => {
  noStore(res);
  const post = getPost.get(req.params.id);
  if (post?.kind !== 'review' || post.removed || !getReviewPassword.get(post.id)) {
    return fail(res, 404, '수정하거나 삭제할 후기를 찾을 수 없습니다.');
  }
  const action = req.path.replace(/\/$/, '').endsWith('/edit') ? 'edit' : 'delete';
  res.send(reviewEditor({ session: auth.ensure(req, res), post, action }));
});

app.post(['/reviews/:id/edit', '/reviews/:id/delete'], reviewPasswordLimit, requireCsrf, async (req, res) => {
  noStore(res);
  const post = getPost.get(req.params.id);
  const credentials = post?.kind === 'review' && !post.removed ? getReviewPassword.get(post.id) : undefined;
  if (!credentials) return fail(res, 404, '수정하거나 삭제할 후기를 찾을 수 없습니다.');
  const action = req.path.replace(/\/$/, '').endsWith('/edit') ? 'edit' : 'delete';
  const fields = action === 'edit' ? { ...reviewFields(req.body), version: str(req.body.version) } : post;
  const render = (status, feedback) => res.status(status).send(reviewEditor({ session: req.session, post, action, fields, feedback }));
  if (!validReviewPassword(req.body.password) || !await checkPassword(req.body.password, credentials.password_hash)) {
    return render(403, '글 비밀번호가 일치하지 않습니다.');
  }
  if (action === 'delete') {
    if (!deleteReview.run(post.id).changes) return fail(res, 404, '삭제할 후기를 찾을 수 없습니다.');
    return res.redirect(303, '/reviews?message=deleted');
  }
  const invalid = reviewTextError(fields);
  if (invalid) return render(422, invalid);
  const updated = updateReview.run(fields.author, fields.title, fields.body, new Date().toISOString(), post.id, fields.version);
  if (!updated.changes) return fail(res, 409, '후기가 변경되었습니다. 상세 페이지를 다시 열어 주세요.');
  res.redirect(303, postUrl(post) + '?message=edited');
});

app.get('/admin', (req, res) => {
  noStore(res);
  const session = auth.ensure(req, res);
  if (session.role !== 'admin') return res.send(adminLogin(session, '', adminEnabled));
  const requestedKind = str(req.query.kind);
  const kind = Object.hasOwn(groups, requestedKind) ? requestedKind : 'notice';
  const page = pageNumber(req.query.page);
  const archived = req.query.deleted === '1';
  const entries = archived
    ? db.prepare('SELECT * FROM posts WHERE kind = ? AND removed = 1 ORDER BY updated_at DESC LIMIT ? OFFSET ?')
      .all(kind, pageSize + 1, (page - 1) * pageSize)
    : publicPosts(db, kind, pageSize + 1, (page - 1) * pageSize);
  const navigation = pager('/admin?kind=' + kind + (archived ? '&amp;deleted=1' : ''), page, entries.length > pageSize);
  const message = { saved: '글을 저장했습니다.', deleted: '공개 페이지에서 글을 내렸습니다.', restored: '글을 다시 공개했습니다.' }[str(req.query.message)];
  res.send(adminList(session, kind, entries.slice(0, pageSize), navigation, archived, message));
});
app.post('/admin/login', loginLimit, requireCsrf, async (req, res) => {
  noStore(res);
  const checked = await checkPassword(req.body.password, adminHash);
  if (!checked || !equal(str(req.body.username), process.env.ADMIN_USERNAME || 'admin')) {
    return res.status(401).send(adminLogin(req.session, '아이디와 비밀번호를 확인해 주세요.', adminEnabled));
  }
  auth.create(req, res, 'admin');
  res.redirect(303, '/admin');
});
app.get('/admin/new', requireAdmin, (req, res) => {
  res.send(editor(req.session, editorKind(req.query.kind) || 'notice'));
});
app.get('/admin/edit/:id', requireAdmin, (req, res) => {
  const post = getPost.get(req.params.id);
  if (!post || post.removed || !editorKind(post.kind)) return fail(res, 404, '수정할 글을 찾을 수 없습니다.');
  res.send(editor(req.session, post.kind, post));
});

app.post(['/admin/save', '/admin/save/:id'], requireAdmin, adminUploadLimit, upload, requireCsrf, async (req, res) => {
  const post = req.params.id ? getPost.get(req.params.id) : undefined;
  if (req.params.id && (!post || post.removed || !editorKind(post.kind))) return fail(res, 404, '수정할 글을 찾을 수 없습니다.');
  const kind = post?.kind || editorKind(req.body.kind);
  if (!kind) return fail(res, 422, '글 분류를 선택해 주세요.');
  const [title, body, details] = ['title', 'body', 'details'].map((key) => str(req.body[key]));
  if (!title || title.length > 120 || body.length > 16000 || details.length > 1000) {
    return res.status(422).send(editor(req.session, kind, post, '제목과 본문의 길이를 확인해 주세요.'));
  }
  if (post && req.body.version !== post.updated_at) return fail(res, 409, '다른 변경 사항이 있습니다. 글을 다시 열어 주세요.');
  const remove = new Set(values(req.body.remove));
  const order = values(req.body.order);
  const kept = (post ? photos(post) : []).map((path, index) => ({ path, index, order: Number(order[index]) || index + 1 }))
    .filter(({ index }) => !remove.has(String(index))).sort((left, right) => left.order - right.order)
    .map(({ path }) => path);
  const added = [];
  if (kept.length + req.files.length > 48) return res.status(422).send(editor(req.session, kind, post, '글에 사진은 48장까지 넣을 수 있습니다.'));

  try {
    for (const file of req.files) {
      const image = sharp(file.buffer, { limitInputPixels: 48_000_000 });
      const metadata = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format)) throw new Error('Unsupported image');
      const name = randomUUID() + '.webp';
      added.push(name);
      await image.rotate().resize({ width: 2200, height: 2200, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 }).toFile(join(uploads, name));
    }
    const savedPhotos = [...kept, ...added.map((name) => 'media/' + name)];
    const now = new Date().toISOString();
    if (post) {
      const changed = db.prepare(`UPDATE posts SET title = ?, body = ?, photos = ?, details = ?, updated_at = ?
        WHERE id = ? AND removed = 0 AND updated_at = ?`)
        .run(title, body, JSON.stringify(savedPhotos), details, now, post.id, post.updated_at);
      if (!changed.changes) {
        discardUploads(added);
        return fail(res, 409, '다른 변경 사항이 있습니다. 글을 다시 열어 주세요.');
      }
    } else {
      insertPost(db, { id: randomUUID(), kind, title, body, details, photos: savedPhotos, createdAt: now });
    }
  } catch (error) {
    discardUploads(added);
    if (error.code || !req.files.length) throw error;
    return res.status(422).send(editor(req.session, kind, post, '사진을 읽을 수 없습니다. JPG, PNG, WebP 이미지를 확인해 주세요.'));
  }
  res.redirect(303, '/admin?kind=' + kind + '&message=saved');
});

function discardUploads(names) {
  for (const name of names) {
    try { unlinkSync(join(uploads, name)); }
    catch (error) { if (error.code !== 'ENOENT') console.error('Upload cleanup failed:', error.code); }
  }
}

app.post('/admin/posts/:id/:action', requireAdmin, requireCsrf, (req, res) => {
  const post = getPost.get(req.params.id);
  const action = req.params.action;
  if (!post || !['delete', 'restore'].includes(action)) return fail(res, 404, '글을 찾을 수 없습니다.');
  const removing = action === 'delete';
  db.prepare('UPDATE posts SET removed = ?, updated_at = ? WHERE id = ?').run(Number(removing), new Date().toISOString(), post.id);
  res.redirect(303, '/admin?kind=' + post.kind + (removing ? '&message=deleted' : '&deleted=1&message=restored'));
});

const legacyRoutes = {
  m11: '/posts/greeting', m12: '/location.html', m21: '/rooms/index.html#room-locations', m22: '/rooms/index.html',
  m23: '/facilities.html', m32: '/guide.html', m33: '/posts/check-in', m34: '/posts/refund',
  m51: '/posts/travel-51', m52: '/posts/travel-52', m53: '/posts/travel-53', m54: '/posts/travel-54',
};
for (const [page, route] of Object.entries(legacyRoutes)) {
  app.get('/' + page + '.php', (_req, res) => res.redirect(301, route));
}
app.get('/bbs/board.php', (req, res) => {
  const board = { m24: ['gallery', '/gallery.html'], m61: ['notice', '/notices'], m62: ['review', '/reviews'] }[str(req.query.bo_table)];
  if (!Array.isArray(board)) return fail(res, 404, '게시판을 찾을 수 없습니다.');
  const id = str(req.query.wr_id);
  if (/^\d+$/.test(id)) {
    const post = getPost.get(board[0] + '-' + id);
    if (!post || post.removed) return fail(res, 404, '게시물을 찾을 수 없습니다.');
    return res.redirect(301, postUrl(post));
  }
  res.redirect(301, board[1]);
});

app.get('/robots.txt', (_req, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /auth/\nSitemap: ${origin}/sitemap.xml\n`));
app.get('/sitemap.xml', (_req, res) => {
  const paths = ['/', '/rooms/index.html', '/facilities.html', '/gallery.html', '/guide.html', '/location.html', '/notices', '/reviews', '/about', '/travel'];
  const entries = db.prepare("SELECT id, kind FROM posts WHERE removed = 0 AND kind <> 'review'").all();
  res.type('application/xml').send(`<?xml version="1.0" encoding="utf-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...paths, ...entries.map(postUrl)].map((path) => `<url><loc>${esc(origin + path)}</loc></url>`).join('')}</urlset>`);
});

app.get('/styles.css', (_req, res) => res.sendFile(fileURLToPath(new URL('styles.css', original))));
app.get('/site-ui.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./site-ui.js', import.meta.url))));
app.get('/site-extra.css', (_req, res) => res.sendFile(fileURLToPath(new URL('./site-extra.css', import.meta.url))));
const publicPhoto = db.prepare(`SELECT 1 FROM posts, json_each(posts.photos)
  WHERE posts.removed = 0 AND json_each.value = ? LIMIT 1`);
const importedPhotoRoot = fileURLToPath(new URL('./legacy-media/', import.meta.url));
app.get('/legacy-media/:board/:name', (req, res, next) => {
  const { board, name } = req.params;
  if (!/^m(?:24|61|62)$/.test(board) || !/^\d+-\d+\.webp$/.test(name)) {
    return fail(res, 404, '사진을 찾을 수 없습니다.');
  }
  const path = 'legacy-media/' + board + '/' + name;
  if (!publicPhoto.get(path) && auth.read(req)?.role !== 'admin') return fail(res, 404, '사진을 찾을 수 없습니다.');
  res.sendFile(name, { root: join(importedPhotoRoot, board),
    cacheControl: false, headers: { 'Cache-Control': 'private, no-store' } }, (error) => { if (error) next(error); });
});
app.use('/assets', express.static(fileURLToPath(new URL('assets/', original)), { index: false, maxAge: '1d' }));
app.get('/media/:name', (req, res, next) => {
  if (!/^[a-f0-9-]{36}\.webp$/.test(req.params.name)) return next();
  const path = 'media/' + req.params.name;
  const attached = publicPhoto.get(path);
  if (!attached && auth.read(req)?.role !== 'admin') return next();
  res.sendFile(req.params.name, { root: uploads, cacheControl: false, headers: { 'Cache-Control': 'private, no-store' } }, (error) => {
    if (error) next(error);
  });
});

app.use((_req, res) => fail(res, 404, '주소를 확인해 주세요.'));
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof multer.MulterError) return fail(res, 422, '사진은 한 번에 최대 8장, 장당 10 MB까지 올릴 수 있습니다.');
  if (error.status >= 400 && error.status < 500) return fail(res, error.status, '입력값과 주소를 확인해 주세요.');
  console.error(error);
  return fail(res, 500, '잠시 뒤 다시 시도해 주세요.');
});

app.listen(port, host, () => console.log('Listening at http://' + host + ':' + port));
