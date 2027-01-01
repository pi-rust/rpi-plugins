'use strict';
// The parser runs locally in WebAssembly. There is no database driver or SQL execution.
const {parse, scan, SqlError} = require('libpg-query');
const keywords = [
  'ALTER TABLE', 'AND', 'AS', 'ASC', 'BEGIN', 'BETWEEN', 'BY', 'CASE', 'CAST', 'COMMIT',
  'CREATE INDEX', 'CREATE TABLE', 'CREATE VIEW', 'DELETE FROM', 'DESC', 'DISTINCT', 'ELSE',
  'END', 'EXISTS', 'EXPLAIN', 'FALSE', 'FILTER', 'FROM', 'FULL JOIN', 'GROUP BY', 'HAVING',
  'ILIKE', 'IN', 'INNER JOIN', 'INSERT INTO', 'IS NULL', 'JOIN', 'LATERAL', 'LEFT JOIN',
  'LIKE', 'LIMIT', 'NOT', 'NULL', 'OFFSET', 'ON', 'ON CONFLICT', 'OR', 'ORDER BY', 'OVER',
  'PARTITION BY', 'PRIMARY KEY', 'REFERENCES', 'RETURNING', 'RIGHT JOIN', 'ROLLBACK',
  'SELECT', 'SET', 'THEN', 'TRUE', 'UNION', 'UNION ALL', 'UPDATE', 'VALUES', 'WHEN', 'WHERE', 'WITH',
];

function enabled(doc) {
  return /\.(?:pgsql|psql)$/i.test(doc.uri) ||
    (/\.(?:sql|ddl|dml)$/i.test(doc.uri) && /^[ \t]*--[ \t]*dialect:[ \t]*postgresql[ \t]*(?:\r?\n|$)/i.test(doc.getText()));
}

async function validate(doc) {
  const text = doc.getText();
  if (!enabled(doc) || !text.trim()) return [];
  try {
    await parse(text);
    return [];
  } catch (error) {
    // libpg-query reports a zero-based code point offset. LSP positions use UTF-16.
    const cursor = error instanceof SqlError && error.sqlDetails?.cursorPosition;
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw error;
    const chars = Array.from(text);
    const offset = chars.slice(0, cursor).join('').length;
    const end = offset + (chars[cursor]?.length ?? 0);
    return [{source:'PostgreSQL', severity:1,
      range:{start:doc.positionAt(offset), end:doc.positionAt(end)},
      message:offset === text.length ? 'Incomplete PostgreSQL statement' : 'PostgreSQL syntax error'}];
  }
}

async function doComplete(doc, position) {
  if (!enabled(doc)) return null;
  const prefix = doc.getText().slice(0, doc.offsetAt(position));
  const word = /[a-z]+$/i.exec(prefix)?.[0];
  if (!word) return null;
  try {
    const last = (await scan(prefix)).tokens.at(-1);
    if (last?.text !== word || (last.tokenName !== 'IDENT' && !last.keywordKind)) return null;
  } catch {
    // Incomplete strings and block comments must not receive keyword suggestions.
    return null;
  }
  const start = doc.positionAt(prefix.length-word.length);
  const items = keywords.filter(label => label.startsWith(word.toUpperCase())).map(label => ({
    label, kind:14, detail:'PostgreSQL', textEdit:{range:{start,end:position},newText:label},
  }));
  return {isIncomplete:false, items};
}

module.exports = {service:{doComplete}, parse:() => null, triggers:[], validate, maxBytes:256*1024};
