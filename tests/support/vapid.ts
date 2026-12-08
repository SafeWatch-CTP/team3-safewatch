import { createECDH } from "node:crypto";

// A fresh VAPID key pair in the form web-push expects: base64url, an
// uncompressed 65-byte P-256 public key and a 32-byte private key.
export function vapidKeys() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const privateKey = ecdh.getPrivateKey();
  return {
    publicKey: ecdh.getPublicKey().toString("base64url"),
    privateKey: Buffer.concat([Buffer.alloc(32 - privateKey.length), privateKey]).toString("base64url"),
  };
}
