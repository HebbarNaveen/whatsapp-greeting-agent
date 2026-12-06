
import { importSPKI, jwtVerify } from 'jose';

interface JwtEnvironment {
  JWT_PUBLIC_KEY_BASE64: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
}

export interface AuthenticatedUser {
  userId: string;
  roles: string[];
}

let publicKeyPromise: ReturnType<typeof importSPKI> | undefined;

async function getPublicKey(env: JwtEnvironment) {
  if (!publicKeyPromise) {
    const decoded = atob(env.JWT_PUBLIC_KEY_BASE64);
    const bytes = Uint8Array.from(decoded, c => c.charCodeAt(0));
    const publicKeyPem = new TextDecoder().decode(bytes);

    publicKeyPromise = importSPKI(publicKeyPem, 'RS256');
  }

  return publicKeyPromise;
}

export async function authenticateRequest(
  request: Request,
  env: JwtEnvironment
): Promise<AuthenticatedUser | null> {
  try {
    const authorization = request.headers.get('Authorization');

    if (!authorization?.startsWith('Bearer ')) {
      return null;
    }

    const token = authorization.substring(7).trim();

    if (!token) {
      return null;
    }

    const publicKey = await getPublicKey(env);

    const { payload } = await jwtVerify(token, publicKey, {
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithms: ['RS256']
    });

    if (!payload.sub) {
      return null;
    }

    const roles = Array.isArray(payload.role)
      ? payload.role.filter((role): role is string => typeof role === 'string')
      : [];

    return {
      userId: payload.sub,
      roles
    };
  } catch {
    return null;
  }
}
