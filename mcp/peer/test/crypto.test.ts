import test from "node:test";
import assert from "node:assert/strict";
import { aad, decrypt, deriveKeys, encrypt, newSecret } from "../src/index.js";

test("round trip; ciphertext does not contain plaintext; nonces differ", () => {
  const s = newSecret();
  const a = deriveKeys(s, "a");
  const b = deriveKeys(s, "b");
  assert.equal(a.roomId, b.roomId);
  assert.deepEqual(a.sendKey, b.recvKey);
  assert.deepEqual(a.recvKey, b.sendKey);
  assert.notDeepEqual(a.sendKey, a.recvKey);
  const msg = Buffer.from("Pizza or dosa? secret-question");
  const w1 = encrypt(a.sendKey, aad(a.roomId, a.sendDir), msg);
  const w2 = encrypt(a.sendKey, aad(a.roomId, a.sendDir), msg);
  assert.notEqual(w1, w2);
  assert.ok(!Buffer.from(w1, "base64").includes("Pizza"));
  assert.deepEqual(decrypt(b.recvKey, aad(b.roomId, b.recvDir), w1), msg);
});

test("tamper, wrong room, wrong direction and truncation all fail", () => {
  const s = newSecret();
  const a = deriveKeys(s, "a");
  const b = deriveKeys(s, "b");
  const w = encrypt(a.sendKey, aad(a.roomId, a.sendDir), Buffer.from("hello"));
  const t = Buffer.from(w, "base64");
  t[t.length - 1]! ^= 1;
  assert.throws(() => decrypt(b.recvKey, aad(b.roomId, b.recvDir), t.toString("base64")));
  assert.throws(() => decrypt(b.recvKey, aad("0".repeat(32), b.recvDir), w));
  assert.throws(() => decrypt(b.recvKey, aad(b.roomId, "b2a"), w));
  assert.throws(() => decrypt(b.recvKey, aad(b.roomId, b.recvDir), w.slice(0, 10)));
});

test("relay token and room id reveal nothing usable as a key", () => {
  const s = newSecret();
  const k = deriveKeys(s, "a");
  assert.notEqual(k.relayToken, k.sendKey.toString("hex"));
  assert.notEqual(k.relayToken, k.recvKey.toString("hex"));
  assert.ok(!k.relayToken.includes(s.toString("hex").slice(0, 16)));
  assert.notEqual(deriveKeys(newSecret(), "a").roomId, k.roomId);
});
