import { NextRequest, NextResponse } from 'next/server';
import { getVectorReadiness } from '@/lib/vectorize';
import { verifyDocumentToken } from '@/lib/document-token';

export const runtime = 'nodejs';

const DOCUMENT_ID_PATTERN = /^doc_[0-9a-f-]{36}$/i;
const MAX_VECTOR_IDS = 5000;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { documentId, documentToken, vectorIds } = body;

    if (typeof documentId !== 'string' || !DOCUMENT_ID_PATTERN.test(documentId) || !Array.isArray(vectorIds)) {
      return NextResponse.json(
        { error: { code: 'INVALID_READINESS_REQUEST', message: 'Valid document readiness data required' } },
        { status: 400 }
      );
    }

    if (!verifyDocumentToken(documentToken, documentId)) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED_DOCUMENT', message: 'Document access is not authorized' } },
        { status: 403 }
      );
    }

    if (
      vectorIds.length === 0 ||
      vectorIds.length > MAX_VECTOR_IDS ||
      vectorIds.some((id) => typeof id !== 'string' || !id.startsWith(`${documentId}-`))
    ) {
      return NextResponse.json(
        { error: { code: 'INVALID_VECTOR_IDS', message: 'Invalid document vector IDs' } },
        { status: 400 }
      );
    }

    const readiness = await getVectorReadiness(vectorIds);
    return NextResponse.json({
      data: {
        documentId,
        status: readiness.ready ? 'ready' : 'processing',
        indexedCount: readiness.indexedCount,
        totalCount: readiness.totalCount
      }
    });
  } catch (error) {
    console.error('Document readiness error:', error);
    return NextResponse.json(
      { error: { code: 'READINESS_ERROR', message: 'Unable to check document indexing status' } },
      { status: 503 }
    );
  }
}
