export function parseCSV(text) {
  if (text === "") {
    return [];
  }

  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (atFieldStart && ch === '"') {
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      atFieldStart = true;
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      atFieldStart = true;
    } else if (ch === "\r") {
      // CRLF record ending: consume the following LF if present.
      if (i + 1 < text.length && text[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      atFieldStart = true;
    } else {
      field += ch;
      atFieldStart = false;
    }
  }

  if (inQuotes) {
    throw new SyntaxError("Unclosed quoted field");
  }

  // Push the final record only if there is pending data. After a
  // trailing record separator, row/field are empty and we are at the
  // start of a fresh field, so no extra empty row is added.
  if (row.length > 0 || field.length > 0 || !atFieldStart) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}
