/** Web Push with the parts every server has: RFC 8291 (encryption) and RFC 8292 (sender identity). */
type Bytes = Uint8Array<ArrayBuffer>;

export function fromBase64Url(text: string): Bytes {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const text = (value: string): Bytes => new Uint8Array(new TextEncoder().encode(value));

function join(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function hkdf(salt: Bytes, input: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", input, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** The two halves of a P-256 key, both base64url, as browsers give them. */
export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

function privateJwk({ publicKey, privateKey }: KeyPair): JsonWebKey {
  const point = fromBase64Url(publicKey);
  return {
    kty: "EC",
    crv: "P-256",
    x: toBase64Url(point.slice(1, 33)),
    y: toBase64Url(point.slice(33, 65)),
    d: privateKey,
  };
}

const curve = { name: "ECDH", namedCurve: "P-256" } as const;

async function freshKeys(): Promise<KeyPair> {
  const pair = await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const [point, jwk] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey),
    crypto.subtle.exportKey("jwk", pair.privateKey),
  ]);
  return { publicKey: toBase64Url(new Uint8Array(point)), privateKey: jwk.d! };
}

/** Only the phone that subscribed can read the result. `fixed` is for the standard's own example. */
export async function encryptPush(
  message: string,
  phoneKey: string,
  phoneAuth: string,
  fixed?: KeyPair & { salt: Bytes },
): Promise<Bytes> {
  const sender = fixed ?? (await freshKeys());
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const receiverPoint = fromBase64Url(phoneKey);
  const senderPoint = fromBase64Url(sender.publicKey);
  const [receiver, own] = await Promise.all([
    crypto.subtle.importKey("raw", receiverPoint, curve, false, []),
    crypto.subtle.importKey("jwk", privateJwk(sender), curve, false, ["deriveBits"]),
  ]);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: receiver }, own, 256),
  );
  const material = await hkdf(
    fromBase64Url(phoneAuth),
    shared,
    join(text("WebPush: info\0"), receiverPoint, senderPoint),
    32,
  );
  const key = await hkdf(salt, material, text("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, material, text("Content-Encoding: nonce\0"), 12);
  const cipherKey = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  // The 2 marks the end of the only record.
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce },
    cipherKey,
    join(text(message), new Uint8Array([2])),
  );
  const size = new Uint8Array([0, 0, 16, 0]);
  return join(
    salt,
    size,
    new Uint8Array([senderPoint.length]),
    senderPoint,
    new Uint8Array(sealed),
  );
}

/** Tells the push service who is sending. */
export async function vapidHeader(
  endpoint: string,
  keys: KeyPair,
  contact: string,
): Promise<string> {
  const part = (value: object) => toBase64Url(text(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: contact,
  })}`;
  const key = await crypto.subtle.importKey(
    "jwk",
    privateJwk(keys),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    text(unsigned),
  );
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

export interface Batch {
  vapid: KeyPair;
  promo: { title: string; message: string };
  targets: { endpoint: string; p256dh: string; auth: string; card: string }[];
}

type Post = (
  url: string,
  init: { method: "POST"; headers: Record<string, string>; body: Bytes },
) => Promise<Response>;

/** Sends one alert to each phone. A phone that is gone for good is reported, to be forgotten. */
export async function deliver(
  { vapid, promo, targets }: Batch,
  contact: string,
  post: Post = fetch,
) {
  let sent = 0;
  let failed = 0;
  const gone: string[] = [];
  await Promise.all(
    targets.map(async (target) => {
      try {
        const body = await encryptPush(
          JSON.stringify({ title: promo.title, body: promo.message, url: `/card/${target.card}` }),
          target.p256dh,
          target.auth,
        );
        const response = await post(target.endpoint, {
          method: "POST",
          headers: {
            Authorization: await vapidHeader(target.endpoint, vapid, contact),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: "86400",
          },
          body,
        });
        if (response.ok) sent++;
        else if (response.status === 404 || response.status === 410) gone.push(target.endpoint);
        else {
          failed++;
          console.error("alert refused", response.status);
        }
      } catch {
        failed++;
      }
    }),
  );
  return { sent, failed, gone };
}
