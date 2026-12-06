
import { importPKCS8, SignJWT } from 'jose';

const ACCESS_TOKEN_LIFETIME_SECONDS = 15 * 60;

let cachedPrivateKeyBase64: string | undefined;
let cachedPrivateKey: Promise<CryptoKey> | undefined;

async function getSigningKey(
  privateKeyBase64: string
): Promise<CryptoKey> {
  if (!privateKeyBase64) {
    throw new Error('JWT private key is not configured.');
  }

  if (
    !cachedPrivateKey ||
    cachedPrivateKeyBase64 !== privateKeyBase64
  ) {
    const binary = atob(privateKeyBase64);
    const bytes = Uint8Array.from(
      binary,
      character => character.charCodeAt(0)
    );

    const privateKeyPem = new TextDecoder().decode(bytes);

    cachedPrivateKeyBase64 = privateKeyBase64;
    cachedPrivateKey = importPKCS8(privateKeyPem, 'RS256');
  }

  return cachedPrivateKey;
}

export interface AccessTokenResult {
  accessToken: string;
  expiresIn: number;
}

export const jwtService = {
  async generateAccessToken(
    userId: string,
    roles: string[],
    privateKeyBase64: string,
    issuer: string,
    audience: string
  ): Promise<AccessTokenResult> {
    if (!userId || !roles.length || !issuer || !audience) {
      throw new Error('Invalid JWT input.');
    }

    const signingKey = await getSigningKey(privateKeyBase64);

    const now = Math.floor(Date.now() / 1000);

    const accessToken = await new SignJWT({
      role: roles,
    })
      .setProtectedHeader({
        alg: 'RS256',
        typ: 'JWT',
        kid: 'v1',
      })
      .setSubject(userId)
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt(now)
      .setExpirationTime(now + ACCESS_TOKEN_LIFETIME_SECONDS)
      .setJti(crypto.randomUUID())
      .sign(signingKey);

    return {
      accessToken,
      expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
    };
  },
};
