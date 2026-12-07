import { parseCSV } from './csv.mjs';
import assert from 'node:assert';

// Empty input
assert.deepStrictEqual(parseCSV(''), []);

// Simple rows
assert.deepStrictEqual(parseCSV('a,b,c'), [['a', 'b', 'c']]);
assert.deepStrictEqual(parseCSV('a,b\nc,d'), [['a', 'b'], ['c', 'd']]);

// CRLF
assert.deepStrictEqual(parseCSV('a,b\r\nc,d'), [['a', 'b'], ['c', 'd']]);

// Trailing newline should not add empty row
assert.deepStrictEqual(parseCSV('a,b\n'), [['a', 'b']]);
assert.deepStrictEqual(parseCSV('a,b\r\n'), [['a', 'b']]);

// Quoted fields with commas
assert.deepStrictEqual(parseCSV('"a,b",c'), [['a,b', 'c']]);

// Quoted fields with newlines
assert.deepStrictEqual(parseCSV('"a\nb",c'), [['a\nb', 'c']]);
assert.deepStrictEqual(parseCSV('"a\r\nb",c'), [['a\r\nb', 'c']]);

// Escaped double quotes
assert.deepStrictEqual(parseCSV('"a""b",c'), [['a"b', 'c']]);

// Empty fields
assert.deepStrictEqual(parseCSV(',,,'), [['', '', '', '']]);
assert.deepStrictEqual(parseCSV('a,,b'), [['a', '', 'b']]);

// Spaces preserved
assert.deepStrictEqual(parseCSV(' a , b '), [[' a ', ' b ']]);

// Unclosed quoted field
assert.throws(() => parseCSV('"abc'), SyntaxError);
assert.throws(() => parseCSV('"abc\ndef'), SyntaxError);

console.log('All tests passed.');