export function parseCSV(text) {
  const rows = [];
  let row = [];        // completed fields in the current record
  let field = '';      // field currently being built
  let inQuotes = false;
  let pending = false; // any content consumed for the current record

  const n = text.length;
  let i = 0;

  while (i < n) {
    const c = text[i];

    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; pending = true; continue;
      }
      field += c; i++; pending = true; continue;
    }

    if (c === '"' && field === '') {
      // opening quote at the start of a fresh field
      inQuotes = true; pending = true; i++; continue;
    }

    if (c === ',') { row.push(field); field = ''; pending = true; i++; continue; }

    if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++; // consume CRLF as one ending
      i++;
      row.push(field); rows.push(row);
      row = []; field = ''; pending = false;
      continue;
    }

    field += c; pending = true; i++;
  }

  if (inQuotes) throw new SyntaxError('Unclosed quoted field');
  if (pending || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}
