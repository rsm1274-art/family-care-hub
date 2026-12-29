export const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  // Chunked to stay under the spread-argument limit on large payloads.
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
};

// Returns Uint8Array<ArrayBuffer>, not the default Uint8Array<ArrayBufferLike>:
// TypeScript 5.7+ only accepts the ArrayBuffer-backed form as a Web Crypto
// BufferSource (iv, salt, data), and every caller passes this to Web Crypto.
export const fromBase64 = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};
