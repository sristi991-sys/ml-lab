// End-to-end encryption for private notes. The passphrase and key never leave this tab.
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (buf) => btoa(Array.from(new Uint8Array(buf), (b) => String.fromCharCode(b)).join(''));
const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
// The problem slug is authenticated with each note, so the server cannot swap one note for another unnoticed.
export async function seal(key, text, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, key, enc.encode(text)))}`;
}
export async function unseal(key, blob, context) {
  const [iv, body] = blob.split('.').map(un64);
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(context) }, key, body));
}
export async function createKey(passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), key = await derive(passphrase, salt);
  return { key, params: { salt: b64(salt), check: await seal(key, 'ml-lab', 'check') } };
}
export async function openKey(passphrase, params) {
  const key = await derive(passphrase, un64(params.salt));
  try { await unseal(key, params.check, 'check'); } catch { throw new Error('That passphrase is not right.'); }
  return key;
}
// Kept in memory until sign-out or reload.
export const session = { key: null };
