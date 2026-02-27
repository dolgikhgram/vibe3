import crypto from "node:crypto";

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function randomString(size = 64) {
  return base64UrlEncode(crypto.randomBytes(size));
}

export function createPkcePair() {
  const codeVerifier = randomString(64);
  const hash = crypto.createHash("sha256").update(codeVerifier).digest();
  const codeChallenge = base64UrlEncode(hash);
  return { codeVerifier, codeChallenge };
}

export class EphemeralStateStore {
  constructor(ttlMs = 10 * 60 * 1000) {
    this.ttlMs = ttlMs;
    this.stateMap = new Map();
  }

  set(state, value) {
    this.stateMap.set(state, { ...value, createdAt: Date.now() });
  }

  getAndDelete(state) {
    const value = this.stateMap.get(state);
    this.stateMap.delete(state);
    if (!value) return null;
    if (Date.now() - value.createdAt > this.ttlMs) return null;
    return value;
  }

  sweepExpired() {
    const now = Date.now();
    for (const [state, value] of this.stateMap.entries()) {
      if (now - value.createdAt > this.ttlMs) {
        this.stateMap.delete(state);
      }
    }
  }
}
