import { NextRequest, NextResponse } from 'next/server';
import { chunkText, extractPDFText } from '@/lib/pdf';
import { generateEmbedding } from '@/lib/embeddings';
import { deleteVectorsByIds, upsertVectors } from '@/lib/vectorize';
import { randomUUID } from 'crypto';
import { createDocumentToken, verifyDocumentToken } from '@/lib/document-token';

export const runtime = 'nodejs';

/**
 * Maximum upload size: 3 MB
 */
const MAX_SIZE = 3 * 1024 * 1024;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

/**
POST /api/documents
 * - Accept PDF uploads
 * - Extract text with page numbers
 * - Chunk text with overlap
 * - Generate embeddings using Cloudflare Workers AI
 * - Upsert into Cloudflare Vectorize
 */
export async function POST(request: NextRequest) {
  try {
    // Check environment configuration
    const requiredEnv = [
      'CLOUDFLARE_ACCOUNT_ID',
      'CLOUDFLARE_API_TOKEN',
      'CLOUDFLARE_VECTORIZE_INDEX_NAME'
    ];
    
    for (const key of requiredEnv) {
      if (!process.env[key]) {
        return NextResponse.json(
          { error: { code: 'CONFIG_ERROR', message: `${key} is not configured` } },
          { status: 500 }
        );
      }
    }

    // Parse multipart form data
    const formData = await request.formData();
    const file = formData.get('file') as File | null;

    if (!file) {
      return NextResponse.json(
        { error: { code: 'MISSING_FILE', message: 'No file uploaded' } },
        { status: 400 }
      );
    }

    // Validate file type
    if (file.type !== 'application/pdf' && !file.name.endsWith('.pdf')) {
      return NextResponse.json(
        { error: { code: 'INVALID_TYPE', message: 'Only PDF files are accepted' } },
        { status: 400 }
      );
    }

    // Validate file size
    if (file.size > MAX_SIZE) {
      return NextResponse.json(
        { error: { code: 'SIZE_EXCEEDED', message: `File size exceeds ${MAX_SIZE / 1024 / 1024}MB limit` } },
        { status: 400 }
      );
    }

    // Read file buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Extract text with page numbers using pdfjs-dist directly
    let pdfPages;
    try {
      pdfPages = await extractPDFText(buffer);
    } catch (error: unknown) {
      return NextResponse.json(
        { error: { code: 'EXTRACTION_ERROR', message: 'Failed to extract PDF text: ' + errorMessage(error) } },
        { status: 400 }
      );
    }

    if (!pdfPages.some((page) => page.text.length > 0)) {
      return NextResponse.json(
        { error: { code: 'NO_CONTENT', message: 'No text content extracted from PDF' } },
        { status: 400 }
      );
    }

    // Chunk text
    const chunks = chunkText(pdfPages, 800, 100);

    if (chunks.length === 0) {
      return NextResponse.json(
        { error: { code: 'NO_CONTENT', message: 'No content found in PDF' } },
        { status: 400 }
      );
    }

    // Generate document ID
    const documentId = `doc_${randomUUID()}`;
    const filename = file.name;

    // Generate embeddings for each chunk
    const vectors = [];
    for (const chunk of chunks) {
      try {
        const embedding = await generateEmbedding(chunk.text);
        vectors.push({
          id: `${documentId}-${chunk.id}`,
          values: embedding,
          namespace: documentId,
          metadata: {
            documentId,
            pageNumber: chunk.pageNumber,
            chunkIndex: chunk.chunkIndex,
            text: chunk.text,
            charStart: chunk.charStart,
            charEnd: chunk.charEnd,
            filename,
            chunkText: chunk.text
          }
        });
      } catch (error: unknown) {
        console.error(`Failed to generate embedding for chunk ${chunk.id}:`, error);
        // Continue with other chunks
      }
    }

    if (vectors.length === 0) {
      return NextResponse.json(
        { error: { code: 'EMBEDDING_ERROR', message: 'Failed to generate any embeddings' } },
        { status: 500 }
      );
    }

    // Upsert vectors to Vectorize
    let upsertResult;
    try {
      upsertResult = await upsertVectors(vectors);
    } catch (error: unknown) {
      return NextResponse.json(
        { error: { code: 'VECTORIZE_ERROR', message: 'Failed to store vectors: ' + errorMessage(error) } },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        documentId,
        filename,
        documentToken: createDocumentToken(documentId),
        totalPages: pdfPages.length,
        totalChunks: chunks.length,
        embeddingsGenerated: upsertResult.count,
        status: 'processing',
        vectorIds: vectors.map((vector) => vector.id),
        mutationIds: upsertResult.mutationIds,
        pages: pdfPages.map((p: { pageNumber: number; text: string }) => ({ 
          pageNumber: p.pageNumber, 
          charCount: p.text.length 
        }))
      }
    });
  } catch (error: unknown) {
    console.error('Document upload error:', error);
    return NextResponse.json(
      { error: { code: 'SERVER_ERROR', message: errorMessage(error) } },
      { status: 500 }
    );
  }
}


export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();
    const { documentId, documentToken, vectorIds } = body;

    if (!verifyDocumentToken(documentToken, documentId)) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED_DOCUMENT', message: 'Document access is not authorized' } },
        { status: 403 }
      );
    }

    if (
      !Array.isArray(vectorIds) ||
      vectorIds.length === 0 ||
      vectorIds.length > 5000 ||
      vectorIds.some((id) => typeof id !== 'string' || !id.startsWith(`${documentId}-`))
    ) {
      return NextResponse.json(
        { error: { code: 'INVALID_VECTOR_IDS', message: 'Invalid document vector IDs' } },
        { status: 400 }
      );
    }

    const mutationIds = await deleteVectorsByIds(vectorIds);
    return NextResponse.json({ data: { documentId, status: 'deleting', mutationIds } });
  } catch (error) {
    console.error('Document cleanup error:', error);
    return NextResponse.json(
      { error: { code: 'CLEANUP_ERROR', message: 'Unable to clean up document vectors' } },
      { status: 503 }
    );
  }
}
