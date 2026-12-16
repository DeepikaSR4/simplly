/**
 * Cloudflare Vectorize client
 * Uses REST API v2 for server-side operations
 */
export interface Vector {
  id: string;
  values: number[];
  namespace: string;
  metadata: {
    documentId: string;
    pageNumber: number;
    chunkIndex: number;
    text: string;
    charStart?: number;
    charEnd?: number;
    [key: string]: unknown;
  };
}

export interface VectorSearchResult {
  id: string;
  score: number;
  values: number[];
  metadata: {
    documentId: string;
    pageNumber: number;
    chunkIndex: number;
    text: string;
    filename?: string;
  };
}

/**
 * Convert vector to NDJSON line format
 */
function vectorToNDJSON(vector: Vector): string {
  return JSON.stringify({
    id: vector.id,
    values: vector.values,
    namespace: vector.namespace,
    metadata: vector.metadata
  });
}

export async function getVectorReadiness(
  vectorIds: string[]
): Promise<{ ready: boolean; indexedCount: number; totalCount: number }> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiKey = process.env.CLOUDFLARE_API_TOKEN;
  const indexName = process.env.CLOUDFLARE_VECTORIZE_INDEX_NAME;

  if (!accountId || !apiKey || !indexName) {
    throw new Error('Cloudflare Vectorize configuration missing');
  }

  if (vectorIds.length === 0) {
    return { ready: false, indexedCount: 0, totalCount: 0 };
  }

  const maxProbeIds = 20;
  const probeIds = vectorIds.length <= maxProbeIds
    ? vectorIds
    : Array.from({ length: maxProbeIds }, (_, index) => {
        const vectorIndex = Math.round(index * (vectorIds.length - 1) / (maxProbeIds - 1));
        return vectorIds[vectorIndex];
      });

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/vectorize/v2/indexes/${indexName}/get_by_ids`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: probeIds }),
    signal: AbortSignal.timeout(5000)
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Vectorize readiness check failed: ${response.status} ${response.statusText} - ${errorText}`);
  }

  const result = await response.json();
  if (!result.success || !result.result) {
    throw new Error('Vectorize readiness check returned an invalid response');
  }

  const indexedCount = Array.isArray(result.result) ? result.result.length : 0;
  return { ready: indexedCount === probeIds.length, indexedCount, totalCount: probeIds.length };
}
/**
 * Upload vectors to Cloudflare Vectorize using NDJSON format
 */
export async function upsertVectors(
  vectors: Vector[]
): Promise<{ success: boolean; count: number; mutationIds: string[] }> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiKey = process.env.CLOUDFLARE_API_TOKEN;
  const indexName = process.env.CLOUDFLARE_VECTORIZE_INDEX_NAME;

  if (!accountId || !apiKey || !indexName) {
    throw new Error('Cloudflare Vectorize configuration missing');
  }

  if (vectors.length === 0) {
    return { success: true, count: 0, mutationIds: [] };
  }

  try {
    // Process in batches of 1000 (Vectorize v2 limit)
    const batchSize = 1000;
    let total = 0;
    const mutationIds: string[] = [];

    for (let i = 0; i < vectors.length; i += batchSize) {
      const batch = vectors.slice(i, i + batchSize);
      const batchNDJSON = batch.map(v => vectorToNDJSON(v)).join('\n') + '\n';
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/vectorize/v2/indexes/${indexName}/upsert`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/x-ndjson'
          },
          body: batchNDJSON
        }
      );

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Vectorize upsert failed: ${response.status} ${response.statusText} - ${errorText}`);
      }

      const result = await response.json();
      
      if (!result.success) {
        throw new Error(`Vectorize upsert not successful: ${JSON.stringify(result)}`);
      }

      // mutationId indicates async processing started
      if (result.result?.mutationId) {
        mutationIds.push(result.result.mutationId);
        total += batch.length;
      } else {
        throw new Error('No mutationId returned from upsert');
      }
    }

    return { success: true, count: total, mutationIds };
  } catch (error) {
    console.error('Vectorize upsert error:', error);
    throw new Error(`Failed to upsert vectors: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Search Vectorize for relevant chunks
 */
export async function searchVectorize(
  queryVector: number[],
  topK: number = 5,
  filter?: { documentId?: string }
): Promise<VectorSearchResult[]> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiKey = process.env.CLOUDFLARE_API_TOKEN;
  const indexName = process.env.CLOUDFLARE_VECTORIZE_INDEX_NAME;

  if (!accountId || !apiKey || !indexName) {
    throw new Error('Cloudflare Vectorize configuration missing');
  }

  try {
    const searchBody: {
      vector: number[];
      topK: number;
      returnValues: boolean;
      returnMetadata: 'all';
      namespace?: string;
    } = {
      vector: queryVector,
      topK: topK,
      returnValues: false,
      returnMetadata: 'all'
    };

    if (filter?.documentId) {
      searchBody.namespace = filter.documentId;
    }

    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/vectorize/v2/indexes/${indexName}/query`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(searchBody)
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Vectorize search failed: ${response.status} ${response.statusText} - ${errorText}`);
    }

    const result = await response.json();
    
    if (!result.success || !result.result) {
      throw new Error(`Vectorize search not successful: ${JSON.stringify(result)}`);
    }

    return result.result.matches || [];
  } catch (error) {
    console.error('Vectorize search error:', error);
    throw new Error(`Failed to search Vectorize: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

export async function deleteVectorsByIds(vectorIds: string[]): Promise<string[]> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiKey = process.env.CLOUDFLARE_API_TOKEN;
  const indexName = process.env.CLOUDFLARE_VECTORIZE_INDEX_NAME;

  if (!accountId || !apiKey || !indexName) {
    throw new Error('Cloudflare Vectorize configuration missing');
  }

  const mutationIds: string[] = [];
  for (let index = 0; index < vectorIds.length; index += 1000) {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/vectorize/v2/indexes/${indexName}/delete_by_ids`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: vectorIds.slice(index, index + 1000) })
      }
    );

    if (!response.ok) {
      throw new Error(`Vectorize delete failed: ${response.status} ${response.statusText}`);
    }

    const result = await response.json();
    if (!result.success || !result.result?.mutationId) {
      throw new Error('Vectorize delete did not return a mutation ID');
    }
    mutationIds.push(result.result.mutationId);
  }

  return mutationIds;
}

/**
 * Delete all vectors for a document (for re-ingestion)
 */
