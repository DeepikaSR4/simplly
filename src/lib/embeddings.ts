import { createHash } from 'crypto';

/**
 * Generate embeddings using Cloudflare Workers AI
 * Uses the @cf/baai/bge-base-en-v1.5 model (768 dimensions)
 */
export async function generateEmbedding(text: string): Promise<number[]> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiKey = process.env.CLOUDFLARE_API_TOKEN;
  // Use bge-base-en-v1.5 which produces 768-dimensional vectors
  const modelId = '@cf/baai/bge-base-en-v1.5';

  if (!accountId || !apiKey) {
    throw new Error('Cloudflare configuration missing (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN)');
  }

  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${modelId}`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          text: text
        })
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Workers AI embedding failed: ${response.status} ${response.statusText} - ${errorText}`);
    }

    const result = await response.json();
    
    // Workers AI returns { success: true, result: { data: [ [embedding] ] } }
    if (result.success && result.result && Array.isArray(result.result.data)) {
      const embeddingArray = result.result.data[0];
      if (Array.isArray(embeddingArray)) {
        // Verify 768 dimensions
        if (embeddingArray.length !== 768) {
          throw new Error(`Expected 768 dimensions, got ${embeddingArray.length}`);
        }
        return embeddingArray;
      }
    }

    throw new Error('Invalid embedding response format');
  } catch (error) {
    console.error('Embedding generation error:', error);
    throw new Error(`Failed to generate embedding: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Compute hash for chunk ID
 */
export function computeChunkId(pageNumber: number, chunkIndex: number, text: string): string {
  const hash = createHash('sha256');
  hash.update(`${pageNumber}-${chunkIndex}-${text.substring(0, 100)}`);
  return hash.digest('hex').substring(0, 16);
}
