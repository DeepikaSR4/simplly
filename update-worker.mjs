import fs from 'fs';

const content = fs.readFileSync('src/app/api/documents/route.ts', 'utf8');

const lines = content.split('\n');

const newLines = [];

let added = false;

for (let i = 0; i < lines.length; i++) {

  const line = lines[i];

  if (!added && line.includes('const MAX_SIZE')) {

    newLines.push('');

    newLines.push('// Worker file path - use local file for Node.js runtime');

    newLines.push('');

    added = true;

  }

  newLines.push(line);

}  

fs.writeFileSync('src/app/api/documents/route.ts', newLines.join('\n'));

console.log('Added worker source configuration');

