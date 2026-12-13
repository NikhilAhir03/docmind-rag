import { sign, verify } from './hmac.js';

describe('hmac', () => {
  const secret = 'test-secret';
  const now = 1_800_000_000;
  const ts = String(now);
  const body = '{"document_id":1}';

  it('accepts a correctly signed body', () => {
    expect(verify(secret, ts, sign(secret, ts, body), body, now)).toEqual({ ok: true });
  });

  it('matches the PHP implementation for a known vector', () => {
    // php -r 'echo hash_hmac("sha256", "1800000000.{\"document_id\":1}", "test-secret");'
    expect(sign(secret, ts, body)).toBe(
      'sha256=451ae2c22b70fbe2b58607ee05953ff5d1e73bb7ed36e06487f333f30512d0dd',
    );
  });

  it('rejects a tampered body', () => {
    const sig = sign(secret, ts, body);
    expect(verify(secret, ts, sig, '{"document_id":2}', now).ok).toBe(false);
  });

  it('rejects the wrong secret', () => {
    expect(verify(secret, ts, sign('other', ts, body), body, now).ok).toBe(false);
  });

  it('rejects old timestamps (replay protection)', () => {
    const old = String(now - 301);
    expect(verify(secret, old, sign(secret, old, body), body, now)).toEqual({
      ok: false,
      reason: 'timestamp outside allowed window',
    });
  });

  it('rejects missing headers and missing secret', () => {
    expect(verify(secret, undefined, undefined, body, now).ok).toBe(false);
    expect(verify('', ts, sign('', ts, body), body, now).ok).toBe(false);
  });
});
