import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const root = new URL('../', import.meta.url);
export const original = new URL('http-www-mdob-co-kr-ckattempt/', root);
export const dataDir = resolve(process.env.DATA_DIR || 'data');
export const legacySite = JSON.parse(readFileSync(new URL('site-data.js', original), 'utf8')
  .replace(/^window\.SITE_DATA = /, '').replace(/;\s*$/, ''));

export const groups = {
  room: '객실', facility: '부대시설', rate: '요금',
  about: '소개', travel: '무의도 관광', notice: '공지사항', gallery: '갤러리', review: '이용후기',
};
export const editorialGroups = Object.keys(groups).filter((kind) => kind !== 'review');

export function openStore() {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(resolve(dataDir, 'site.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '', photos TEXT NOT NULL DEFAULT '[]',
      details TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      owner TEXT, removed INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS posts_kind_date ON posts(kind, removed, created_at);
    CREATE TABLE IF NOT EXISTS sessions (
      hash TEXT PRIMARY KEY, role TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '', csrf TEXT NOT NULL,
      expires INTEGER NOT NULL, oauth TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS review_passwords (
      post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS site_settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS review_rate_limits (ip_key TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS review_rate_expiry ON review_rate_limits(expires);
    CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY);
  `);
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function insertPost(db, post, ignore = false) {
  return db.prepare(`
    INSERT ${ignore ? 'OR IGNORE' : ''} INTO posts
      (id, kind, title, body, photos, details, author, created_at, updated_at, owner)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(post.id, post.kind, post.title, post.body || '', JSON.stringify(post.photos || []),
    post.details || '', post.author || '', post.createdAt, post.createdAt, post.owner ?? null);
}

export function seed(db) {
  transaction(db, () => {
    const migrated = db.prepare('SELECT 1 FROM migrations WHERE id = ?');
    if (!migrated.get('legacy-2026-05')) {
      const date = '2026-05-05';
      const rooms = legacySite.rooms.map((room, index) => ({
        id: room.slug, kind: 'room', title: room.name, body: room.summary,
        photos: room.images, details: [room.building, room.layout, room.view].join('\n'),
        createdAt: `${date}T00:00:0${5 - index}+09:00`,
      }));
      const facilities = legacySite.facilities.map((facility, index) => ({
        id: `facility-${index + 1}`, kind: 'facility', title: facility.name, photos: [facility.image],
        createdAt: `${date}T00:00:0${5 - index}+09:00`,
      }));
      const gallery = JSON.parse(readFileSync(new URL('./legacy-gallery.json', import.meta.url), 'utf8'));
      const pages = JSON.parse(readFileSync(new URL('./legacy-pages.json', import.meta.url), 'utf8'));
      for (const post of [...rooms, ...facilities, ...gallery, ...pages]) insertPost(db, post, true);
      db.prepare('INSERT INTO migrations VALUES (?)').run('legacy-2026-05');
    }
    if (!migrated.get('legacy-public-2026-12')) {
      const travel = JSON.parse(readFileSync(new URL('./legacy-travel.json', import.meta.url), 'utf8'));
      for (const post of travel) insertPost(db, post, true);
      db.prepare('INSERT INTO migrations VALUES (?)').run('legacy-public-2026-12');
    }
    if (!migrated.get('public-legacy-reviews')) {
      const reviews = JSON.parse(readFileSync(new URL('./legacy-boards.json', import.meta.url), 'utf8'));
      for (const post of reviews) insertPost(db, post, true);
      db.prepare('INSERT INTO migrations VALUES (?)').run('public-legacy-reviews');
    }
    if (!migrated.get('legacy-barbecue-photos')) {
      const prefix = 'assets/photos/facilities/bu_04';
      const cover = prefix + '.jpg';
      const photos = [cover, ...[1, 2, 3].map((index) => prefix + '_' + index + '.webp')];
      db.prepare(`UPDATE posts SET photos = ? WHERE id = 'facility-3'
        AND updated_at = created_at AND photos = ?`).run(JSON.stringify(photos), JSON.stringify([cover]));
      db.prepare('INSERT INTO migrations VALUES (?)').run('legacy-barbecue-photos');
    }
    if (!migrated.get('legacy-media-paths')) {
      db.prepare(`UPDATE posts SET photos = replace(photos, 'assets/photos/imported/', 'legacy-media/')
        WHERE instr(photos, 'assets/photos/imported/') > 0`).run();
      db.prepare('INSERT INTO migrations VALUES (?)').run('legacy-media-paths');
    }
    if (!migrated.get('hide-woodland-shelter')) {
      db.prepare('UPDATE posts SET removed = 1, updated_at = ? WHERE id = ? AND kind = ? AND removed = 0')
        .run(new Date().toISOString(), 'facility-1', 'facility');
      db.prepare('INSERT INTO migrations VALUES (?)').run('hide-woodland-shelter');
    }
    if (!migrated.get('remove-preview-copy')) {
      db.prepare("UPDATE posts SET removed = 1 WHERE id IN ('preview-notice', 'preview-review')").run();
      const update = db.prepare('UPDATE posts SET body = ?, updated_at = ? WHERE id = ? AND body = ?');
      const pages = JSON.parse(readFileSync(new URL('./legacy-pages.json', import.meta.url), 'utf8'));
      const oldBodies = {
        "greeting": "배포 테스트 화면입니다.",
        "barbecue": "테스트 화면에서는 시설 이용을 신청할 수 없습니다.",
        "house-rules": "테스트 화면에는 실제 요금과 결제 정보가 표시되지 않습니다.",
        "reservation-guide": "테스트 화면에서는 예약을 받지 않습니다.",
        "check-in": "입퇴실 안내를 확인하는 테스트 페이지입니다.",
        "refund": "테스트 화면에서는 결제와 환불이 이루어지지 않습니다."
      };
      const now = new Date().toISOString();
      for (const page of pages) update.run(page.body, now, page.id, oldBodies[page.id]);
      db.prepare('INSERT INTO migrations VALUES (?)').run('remove-preview-copy');
    }
    if (!migrated.get('karaoke-haedanghwa-only')) {
      db.prepare('UPDATE posts SET title = ?, updated_at = ? WHERE id = ? AND kind = ? AND title = ?')
        .run('노래방 (해당화 객실 전용)', new Date().toISOString(), 'facility-5', 'facility', '노래방');
      db.prepare('INSERT INTO migrations VALUES (?)').run('karaoke-haedanghwa-only');
    }
  });
}

export function publicPosts(db, kind, limit = 500, offset = 0) {
  return db.prepare('SELECT * FROM posts WHERE kind = ? AND removed = 0 ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
    .all(kind, limit, offset);
}
