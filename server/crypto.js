import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const COST = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

/** Field encryption (AES-256-GCM) and keyed lookups. Separate keys are derived for each job. */
export function createVault(masterKey) {
  const derive = (info) => Buffer.from(hkdfSync('sha256', masterKey, '', info, 32));
  const encKey = derive('ml-lab/fields/v1');
  const idxKey = derive('ml-lab/email-index/v1');
  const linkKey = derive('ml-lab/links/v1');
  return {
    // `context` is authenticated, so a ciphertext copied into another column will not decrypt.
    encrypt(text, context) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', encKey, iv).setAAD(Buffer.from(context));
      const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    decrypt(blob, context) {
      const b = Buffer.from(blob);
      const d = createDecipheriv('aes-256-gcm', encKey, b.subarray(0, 12)).setAAD(Buffer.from(context));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
    },
    emailIndex: (email) => createHmac('sha256', idxKey).update(normalizeEmail(email)).digest('hex'),
    sign: (text) => createHmac('sha256', linkKey).update(text).digest('base64url'),
    verify(text, signature) {
      const a = Buffer.from(this.sign(text)), b = Buffer.from(String(signature));
      return a.length === b.length && timingSafeEqual(a, b);
    },
  };
}

export const normalizeEmail = (e) => e.trim().toLowerCase();
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, 32, COST);
  return `scrypt$17$${salt.toString('base64')}$${key.toString('base64')}`;
}

const DUMMY = `scrypt$17$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`;

/** Does the same work when there is no account, so timing does not reveal who is registered. */
export async function checkPassword(password, stored) {
  const [, , salt, key] = (stored || DUMMY).split('$');
  const got = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, COST);
  return timingSafeEqual(got, Buffer.from(key, 'base64')) && Boolean(stored);
}
