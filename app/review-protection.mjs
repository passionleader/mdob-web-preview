import { createHmac, randomBytes } from 'node:crypto';
import { ipKeyGenerator } from 'express-rate-limit';

export const challengeHost = 'https://challenges.cloudflare.com';
export const challengeAction = 'review_post';
export const cooldownMs = 10 * 60_000;
export const reviewPasswordMin = 8;
export const reviewPasswordMax = 128;

export function validReviewPassword(value) {
  return typeof value === 'string' && value.length >= reviewPasswordMin
    && value.length <= reviewPasswordMax && value.trim().length >= reviewPasswordMin;
}

export function containsReviewLink(...fields) {
  return fields.some((field) => /(?:https?:\s*\/\/|www\.|\b[a-z\d-]+\.(?:com|net|org|kr|io|co|me|click|xyz|info|link|shop|biz|gg|ly|to|site)\b)/iu
    .test(field.normalize('NFKC')));
}

export function reviewRateStore(db) {
  db.prepare('INSERT OR IGNORE INTO site_settings (name, value) VALUES (?, ?)')
    .run('review-ip-key', randomBytes(32).toString('hex'));
  const key = db.prepare('SELECT value FROM site_settings WHERE name = ?').get('review-ip-key').value;
  const removeExpired = db.prepare('DELETE FROM review_rate_limits WHERE expires <= ?');
  const find = db.prepare('SELECT expires FROM review_rate_limits WHERE ip_key = ?');
  const record = db.prepare('INSERT INTO review_rate_limits (ip_key, expires) VALUES (?, ?)');
  removeExpired.run(Date.now());
  return {
    ipKey: (ip) => createHmac('sha256', key).update(ipKeyGenerator(ip, 64)).digest('hex'),
    remaining(ipKey, now) {
      removeExpired.run(now);
      return Math.max(0, (find.get(ipKey)?.expires || 0) - now);
    },
    record: (ipKey, now) => record.run(ipKey, now + cooldownMs),
  };
}

export function reviewChallenge(origin) {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim();
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!siteKey && !secretKey) return undefined;
  if (!siteKey || !secretKey) throw new Error('Configure both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY.');
  const { hostname } = new URL(origin);

  return {
    siteKey,
    async verify(token) {
      if (typeof token !== 'string' || !token || token.length > 2048) return false;
      const response = await fetch(challengeHost + '/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: secretKey, response: token }),
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      if (!response.ok) throw new Error('Turnstile verification unavailable');
      const result = await response.json();
      return result.success === true && result.hostname === hostname && result.action === challengeAction;
    },
  };
}
