import { createHmac, timingSafeEqual } from 'crypto';

const TOKEN_TTL_SECONDS = 4 * 60 * 60;
const DOCUMENT_ID_PATTERN = /^doc_[0-9a-f-]{36}$/i;

type DocumentTokenPayload = {
  documentId: string;
  expiresAt: number;
};

function getSigningSecret(): string {
  const secret = process.env.DOCUMENT_TOKEN_SECRET || process.env.CLOUDFLARE_API_TOKEN;
  if (!secret) throw new Error('Document token signing secret is not configured');
  return secret;
}

function sign(encodedPayload: string): string {
  return createHmac('sha256', getSigningSecret()).update(encodedPayload).digest('base64url');
}

export function createDocumentToken(documentId: string): string {
  if (!DOCUMENT_ID_PATTERN.test(documentId)) throw new Error('Invalid document ID');
  const payload: DocumentTokenPayload = {
    documentId,
    expiresAt: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encodedPayload}.${sign(encodedPayload)}`;
}

export function verifyDocumentToken(token: unknown, expectedDocumentId: unknown): boolean {
  if (typeof token !== 'string' || typeof expectedDocumentId !== 'string') return false;
  const [encodedPayload, suppliedSignature, extra] = token.split('.');
  if (!encodedPayload || !suppliedSignature || extra) return false;

  const expectedSignature = sign(encodedPayload);
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return false;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as DocumentTokenPayload;
    return (
      payload.documentId === expectedDocumentId &&
      DOCUMENT_ID_PATTERN.test(payload.documentId) &&
      Number.isInteger(payload.expiresAt) &&
      payload.expiresAt > Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}