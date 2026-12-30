// LAN previews may have getRandomValues but no SubtleCrypto or randomUUID.
export function localId() {
  return crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
}

export async function fingerprint(bytes: ArrayBuffer) {
  if (crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
  }
  return portableFingerprint(bytes);
}

export async function portableFingerprint(bytes: ArrayBuffer) {
  const { sha256 } = await import('@noble/hashes/sha2.js');
  return Array.from(sha256(new Uint8Array(bytes)), (v) => v.toString(16).padStart(2, '0')).join('');
}
