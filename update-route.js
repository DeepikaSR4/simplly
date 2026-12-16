import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const routePath = path.join(__dirname, 'src/app/api/documents/route.ts');
let content = fs.readFileSync(routePath, 'utf8');

// Find the start of extractPDFTextFromBuffer function
const startComment = '/**\n * Extract text from PDF buffer using pdfjs-dist directly';
const startIndex = content.indexOf(startComment);

if (startIndex === -1) {
  console.error('Could not find the function to replace');
  process.exit(1);
}

const newFunction = `/**\n * Extract text from PDF buffer using pdfjs-dist directly\n */\nasync function extractPDFTextFromBuffer(buffer: Buffer): Promise<{ text: string; numpages: number }> {\n  // Use legacy build for Node.js environment\n  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');\n  \n  // Set the worker source to use local file\n  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;\n  \n  // Convert Buffer to Uint8Array\n  const uint8Array = new Uint8Array(buffer);\n  \n  const loadingTask = pdfjs.getDocument({\n    data: uint8Array\n  });\n  \n  const doc = await loadingTask.promise;\n  \n  let fullText = '';\n  for (let i = 1; i <= doc.numPages; i++) {\n    const page = await doc.getPage(i);\n    const textContent = await page.getTextContent();\n    const pageText = textContent.items.map((item: any) => item.str).join(' ');\n    fullText += pageText + '\\n';\n    if (i < doc.numPages) fullText += '\\f'; // Form feed separator\n  }\n  \n  return {\n    text: fullText,\n    numpages: doc.numPages\n  };\n}`;

// Find the end of the function (next function or export)
const nextExportIndex = content.indexOf('/**\n * POST /api/documents', startIndex);

if (nextExportIndex === -1) {
  console.error('Could not find end of function');
  process.exit(1);
}

const newContent = content.substring(0, startIndex) + newFunction + '\n\n' + content.substring(nextExportIndex);
fs.writeFileSync(routePath, newContent, 'utf8');
console.log('Updated route.ts successfully');
