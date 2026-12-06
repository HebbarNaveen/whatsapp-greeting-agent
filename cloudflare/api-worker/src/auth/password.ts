
const ITERATIONS = 100_000;
const KEY_LENGTH = 256;
const SALT_LENGTH = 16;

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const padded = base64.padEnd(
    base64.length + (4 - base64.length % 4) % 4,
    '='
  );

  return Uint8Array.from(
    atob(padded),
    character => character.charCodeAt(0)
  );
}

async function derivePasswordHash(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    key,
    KEY_LENGTH
  );

  return new Uint8Array(derivedBits);
}

function constantTimeEquals(
  first: Uint8Array,
  second: Uint8Array
): boolean {
  if (first.length !== second.length) {
    return false;
  }

  let difference = 0;

  for (let i = 0; i < first.length; i++) {
    difference |= first[i] ^ second[i];
  }

  return difference === 0;
}

export const passwordService = {
  async hash(password: string): Promise<string> {
    if (!password || password.length > 1024) {
      throw new Error('Invalid password input.');
    }

    const salt = crypto.getRandomValues(
      new Uint8Array(SALT_LENGTH)
    );

    const hash = await derivePasswordHash(
      password,
      salt,
      ITERATIONS
    );

    return [
      'pbkdf2-sha256',
      ITERATIONS.toString(),
      toBase64Url(salt),
      toBase64Url(hash),
    ].join('$');
  },

  async verify(
    password: string,
    storedHash: string
  ): Promise<boolean> {
    try {
      if (!password || password.length > 1024) {
        return false;
      }

      const parts = storedHash.split('$');

      if (parts.length !== 4 || parts[0] !== 'pbkdf2-sha256') {
        return false;
      }

      const iterations = Number(parts[1]);

      if (
        !Number.isInteger(iterations) ||
        iterations < 100_000 ||
        iterations > 1_000_000
      ) {
        return false;
      }

      const salt = fromBase64Url(parts[2]);
      const expectedHash = fromBase64Url(parts[3]);

      if (salt.length !== SALT_LENGTH || expectedHash.length !== 32) {
        return false;
      }

      const actualHash = await derivePasswordHash(
        password,
        salt,
        iterations
      );

      return constantTimeEquals(actualHash, expectedHash);
    } catch {
      return false;
    }
  },
};
