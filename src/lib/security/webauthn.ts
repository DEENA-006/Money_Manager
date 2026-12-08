import crypto from "node:crypto";

export function base64UrlToUint8Array(base64url: string): Uint8Array {
  const padLen = (4 - (base64url.length % 4)) % 4;
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat(padLen);
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(base64, "base64"));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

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
