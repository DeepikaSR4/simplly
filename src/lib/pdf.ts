export interface PDFPage {
  text: string;
  pageNumber: number;
}

export async function extractPDFText(buffer: Buffer): Promise<PDFPage[]> {
  const { default: pdfParse } = await import('pdf-parse/lib/pdf-parse.js');
  const pageTexts: string[] = [];

  await pdfParse(buffer, {
    pagerender: async (pageData) => {
      const content = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      const text = content.items
        .map((item: { str?: string }) => item.str ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      pageTexts.push(text);
      return text;
    },
  });

  return pageTexts.map((text, index) => ({
    text,
    pageNumber: index + 1,
  }));
}

/**
 * Chunk text into smaller pieces with overlap
 */
export interface Chunk {
  id: string;
  text: string;
  pageNumber: number;
  chunkIndex: number;
  charStart: number;
  charEnd: number;
}

export function chunkText(pdfPages: PDFPage[], chunkSize = 800, overlap = 100): Chunk[] {
  const chunks: Chunk[] = [];
  
  for (const page of pdfPages) {
    const text = page.text;
    let start = 0;
    let chunkIndex = 0;
    
    while (start < text.length) {
      const end = start + chunkSize;
      const chunkText = text.slice(start, end).trim();
      
      if (chunkText.length > 0) {
        chunks.push({
          id: `${page.pageNumber}-${chunkIndex}`,
          text: chunkText,
          pageNumber: page.pageNumber,
          chunkIndex: chunkIndex,
          charStart: start,
          charEnd: Math.min(end, text.length)
        });
      }
      
      start = end - overlap;
      chunkIndex++;
    }
  }
  
  return chunks;
}
