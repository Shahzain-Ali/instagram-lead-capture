const crypto = require('crypto');

// Meta signs the raw bytes of the request body with the app secret.
// Re-serialising the parsed JSON would change those bytes and break the check,
// which is why the webhook hands this node the raw body instead.
const secret = String($env.META_APP_SECRET || '').trim();
if (!secret) {
  throw new Error('META_APP_SECRET is not set on the container - signature verification cannot run.');
}

const item    = $input.first();
const headers = item.json.headers || {};
const sent    = String(headers['x-hub-signature-256'] || '');

if (!item.binary || !item.binary.data) {
  return [{ json: { valid: false, reason: 'no raw body - is Raw Body enabled on the webhook?' } }];
}
const raw = Buffer.from(item.binary.data.data, 'base64');

const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');

// Compared byte by byte in constant time: a plain === leaks, through timing,
// how much of a guessed signature was correct.
let valid = false;
try {
  const a = Buffer.from(sent);
  const b = Buffer.from(expected);
  valid = a.length === b.length && crypto.timingSafeEqual(a, b);
} catch (e) {
  valid = false;
}

if (!valid) {
  return [{ json: { valid: false, reason: sent ? 'signature mismatch' : 'no signature header' } }];
}

// Shape kept exactly as the rest of the workflow expects it.
return [{ json: {
  valid: true,
  body: JSON.parse(raw.toString('utf8')),
  headers,
  query: item.json.query || {}
} }];
