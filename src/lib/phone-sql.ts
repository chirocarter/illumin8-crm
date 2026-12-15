// Phone matching in SQL, the server-side half of phoneQueryDigits in phone.ts.
import { sql, type Column, type SQL } from "drizzle-orm";

/** The column with phone punctuation removed, so it compares as bare digits. */
export function phoneDigitsSQL(col: Column | SQL): SQL<string> {
  return sql<string>`replace(replace(replace(replace(replace(replace(coalesce(${col}, ''),
    '(', ''), ')', ''), '-', ''), ' ', ''), '.', ''), '+', '')`;
}

/** The column's digits contain `digits` (already digits-only, from phoneQueryDigits). */
export function phoneContains(col: Column | SQL, digits: string): SQL {
  return sql`${phoneDigitsSQL(col)} LIKE ${"%" + digits + "%"}`;
}
