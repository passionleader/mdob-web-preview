import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export const hashPattern = /^[a-f0-9]{32}:[a-f0-9]{128}$/;

export async function makeHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 64)).toString('hex')}`;
}

export async function checkPassword(password, hash) {
  if (!hashPattern.test(hash || '') || typeof password !== 'string' || password.length > 256) return false;
  const [salt, expected] = hash.split(':');
  return timingSafeEqual(await derive(password, salt, 64), Buffer.from(expected, 'hex'));
}
