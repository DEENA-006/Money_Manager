import crypto from "node:crypto";
import { base64UrlToUint8Array, uint8ArrayToBase64Url } from "@/lib/security/base64url";

export { base64UrlToUint8Array, uint8ArrayToBase64Url };

export function generateWebAuthnChallenge(): string {
  return uint8ArrayToBase64Url(crypto.randomBytes(32));
}

export function parseWebAuthnClientData(clientDataB64Url: string): {
  type: string;
  challenge: string;
  origin: string;
} | null {
  try {
    const json = Buffer.from(base64UrlToUint8Array(clientDataB64Url)).toString("utf8");
    const parsed = JSON.parse(json) as {
      type?: unknown;
      challenge?: unknown;
      origin?: unknown;
    };
    if (
      typeof parsed.type !== "string" ||
      typeof parsed.challenge !== "string" ||
      typeof parsed.origin !== "string"
    ) {
      return null;
    }
    return {
      type: parsed.type,
      challenge: parsed.challenge,
      origin: parsed.origin,
    };
  } catch {
    return null;
  }
}

/**
 * Verifies a WebAuthn assertion signature against a stored Base64 SPKI public key (ECDSA P-256 / RS256).
 */
export function verifyWebAuthnAssertionSignature(params: {
  publicKeySpkiBase64: string;
  authenticatorDataB64Url: string;
  clientDataJSONB64Url: string;
  signatureB64Url: string;
  expectedChallenge: string;
}): boolean {
  const clientData = parseWebAuthnClientData(params.clientDataJSONB64Url);
  if (!clientData) return false;
  if (clientData.type !== "webauthn.get") return false;
  if (clientData.challenge !== params.expectedChallenge) return false;

  try {
    const authData = base64UrlToUint8Array(params.authenticatorDataB64Url);
    if (authData.length < 37) return false;
    // Flag bit 0 = User Present (UP) must be set
    if ((authData[32]! & 0x01) === 0) return false;

    const clientDataBytes = base64UrlToUint8Array(params.clientDataJSONB64Url);
    const clientDataHash = crypto.createHash("sha256").update(clientDataBytes).digest();
    const signedData = Buffer.concat([Buffer.from(authData), clientDataHash]);
    const signature = Buffer.from(base64UrlToUint8Array(params.signatureB64Url));

    const keyObj = crypto.createPublicKey({
      key: Buffer.from(params.publicKeySpkiBase64, "base64"),
      format: "der",
      type: "spki",
    });

    return crypto.verify("sha256", signedData, keyObj, signature);
  } catch {
    return false;
  }
}
