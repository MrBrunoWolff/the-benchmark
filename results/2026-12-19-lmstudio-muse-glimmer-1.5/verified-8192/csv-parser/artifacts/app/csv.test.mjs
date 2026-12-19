import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV } from "./csv.mjs";

test("empty input", () => {
  assert.deepEqual(parseCSV(""), []);
});

test("simple LF records", () => {
  assert.deepEqual(parseCSV("a,b,c\nd,e,f"), [["a", "b", "c"], ["d", "e", "f"]]);
});

test("CRLF record endings", () => {
  assert.deepEqual(parseCSV("a,b\r\nc,d\r\n"), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseCSV("a\r\nb"), [["a"], ["b"]]);
});

test("trailing separator adds no extra row", () => {
  assert.deepEqual(parseCSV("a,b\n"), [["a", "b"]]);
  assert.deepEqual(parseCSV("a,b\r\n"), [["a", "b"]]);
  assert.deepEqual(parseCSV("\n"), [[""]]);
  assert.deepEqual(parseCSV("a\n\n"), [["a"], [""]]);
});

test("final record without newline", () => {
  assert.deepEqual(parseCSV("a,b"), [["a", "b"]]);
  assert.deepEqual(parseCSV("single"), [["single"]]);
});

test("empty fields", () => {
  assert.deepEqual(parseCSV(","), [["", ""]]);
  assert.deepEqual(parseCSV("a,,c\n,,"), [["a", "", "c"], ["", "", ""]]);
  assert.deepEqual(parseCSV('""'), [[""]]);
  assert.deepEqual(parseCSV('"",x'), [["", "x"]]);
});

test("quoted fields with commas and newlines", () => {
  assert.deepEqual(parseCSV('"a,b",c'), [["a,b", "c"]]);
  assert.deepEqual(parseCSV('"a\nb",c\nd,e'), [["a\nb", "c"], ["d", "e"]]);
  assert.deepEqual(parseCSV('"a\r\nb",c'), [["a\r\nb", "c"]]);
});

test("escaped double quotes", () => {
  assert.deepEqual(parseCSV('"a""b"'), [['a"b']]);
  assert.deepEqual(parseCSV('"""x"""'), [['"x"']]);
  assert.deepEqual(parseCSV('"a""",b'), [['a"', "b"]]);
});

test("preserves spaces", () => {
  assert.deepEqual(parseCSV(" a , b \n c "), [[" a ", " b "], [" c "]]);
  assert.deepEqual(parseCSV('" a ",b'), [[" a ", "b"]]);
});

test("unclosed quoted field throws SyntaxError", () => {
  assert.throws(() => parseCSV('"abc'), SyntaxError);
  assert.throws(() => parseCSV('a,"bc\nd'), SyntaxError);
  assert.throws(() => parseCSV('"a""'), SyntaxError);
});
