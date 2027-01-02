// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  deliver,
  encryptPush,
  fromBase64Url,
  toBase64Url,
  vapidHeader,
} from "@/lib/web-push.server";

// The worked example of RFC 8291, section 5 and appendix A.
const example = {
  plain: "When I grow up, I want to be a watermelon",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  receiver:
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  senderPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  senderPublic:
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml" +
    "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT" +
    "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

describe("web push", () => {
  it("encrypts exactly as the standard's example", async () => {
    const body = await encryptPush(example.plain, example.receiver, example.auth, {
      publicKey: example.senderPublic,
      privateKey: example.senderPrivate,
      salt: fromBase64Url(example.salt),
    });
    expect(toBase64Url(body)).toBe(example.body);
  });

  it("signs the sender's identity for the push service", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const publicKey = toBase64Url(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    );
    const header = await vapidHeader(
      "https://fcm.googleapis.com/fcm/send/abc",
      { publicKey, privateKey: jwk.d! },
      "https://pos.example.com",
    );
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(key).toBe(publicKey);
    const [head, claims, signature] = token!.split(".");
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        pair.publicKey,
        fromBase64Url(signature!),
        new TextEncoder().encode(`${head}.${claims}`),
      ),
    ).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims!)))).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: "https://pos.example.com",
    });
  });
});

describe("delivering one batch", () => {
  const phoneKeys = async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
      "deriveBits",
    ]);
    return {
      p256dh: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
      auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))),
    };
  };
  const signer = async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
    ]);
    return {
      publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
      privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!,
    };
  };

  it("counts what was sent and reports the phones that are gone", async () => {
    const keys = await phoneKeys();
    const target = (name: string) => ({
      ...keys,
      endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
      card: "abc",
    });
    const requests: { url: string; headers: Record<string, string> }[] = [];
    const result = await deliver(
      {
        vapid: await signer(),
        promo: { title: "Promo", message: "Free drink today" },
        targets: [target("ok"), target("gone"), target("refused"), target("offline")],
      },
      "https://pos.example.com",
      async (url, init) => {
        requests.push({ url, headers: init.headers });
        if (url.endsWith("offline")) throw new Error("network");
        return new Response(null, {
          status: url.endsWith("ok") ? 201 : url.endsWith("gone") ? 410 : 400,
        });
      },
    );
    expect(result).toEqual({
      sent: 1,
      failed: 2,
      gone: ["https://fcm.googleapis.com/fcm/send/gone"],
    });
    expect(requests).toHaveLength(4);
    expect(requests[0]!.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(requests[0]!.headers["TTL"]).toBe("86400");
    expect(requests[0]!.headers["Authorization"]).toMatch(/^vapid t=.+, k=.+$/);
  });
});
