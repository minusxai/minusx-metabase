import { applySQLEdits, type SQLEdits } from "./sqlQuery";

describe('applySQLEdits', () => {
  it('inserts new_sql literally when replacing the first occurrence', () => {
    const edits: SQLEdits = [
      { old_sql: 'SELECT 1', new_sql: "SELECT '$$' AS a, '$&' AS b, '$1' AS c, '$`' AS d", replace_all: false },
    ];
    expect(applySQLEdits('SELECT 1', edits)).toBe("SELECT '$$' AS a, '$&' AS b, '$1' AS c, '$`' AS d");
  });

  it('gives the same result as replace_all for a single occurrence', () => {
    const sql = 'SELECT price FROM t';
    const new_sql = "'$$' || price";
    const first = applySQLEdits(sql, [{ old_sql: 'price', new_sql, replace_all: false }]);
    const all = applySQLEdits(sql, [{ old_sql: 'price', new_sql, replace_all: true }]);
    expect(first).toBe("SELECT '$$' || price FROM t");
    expect(all).toBe(first);
  });

  it('replaces only the first occurrence when replace_all is false', () => {
    expect(applySQLEdits('a a a', [{ old_sql: 'a', new_sql: 'b', replace_all: false }])).toBe('b a a');
  });
});
