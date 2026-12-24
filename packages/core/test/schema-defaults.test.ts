import { is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { getTableColumns } from "drizzle-orm/utils";
import { describe, expect, it } from "vitest";
import * as schema from "../src/db/schema.js";

describe("schema column defaults", () => {
  it("generates a value for every client-side default across all tables", () => {
    let invoked = 0;
    for (const value of Object.values(schema)) {
      if (!is(value, PgTable)) continue;
      for (const column of Object.values(getTableColumns(value))) {
        const metadata = column as unknown as { defaultFn?: () => unknown };
        if (!metadata.defaultFn) continue;
        expect(metadata.defaultFn(), "schema default must produce a value").toBeDefined();
        invoked += 1;
      }
    }
    expect(invoked).toBeGreaterThan(8);
  });

  it("resolves every inline foreign-key reference callback to a table column", () => {
    const foreignKeySymbol = Symbol.for("drizzle:PgInlineForeignKeys");
    let invoked = 0;
    for (const value of Object.values(schema)) {
      if (!is(value, PgTable)) continue;
      const raw = value as unknown as Record<symbol, unknown>;
      const keys = raw[foreignKeySymbol] as
        Array<{ reference: () => { columns?: unknown[]; foreignTable?: unknown } }> | undefined;
      for (const key of keys ?? []) {
        const target = key.reference();
        expect(
          target.columns?.length,
          "foreign-key reference callback must resolve its target columns",
        ).toBeGreaterThan(0);
        expect(target.foreignTable).toBeDefined();
        invoked += 1;
      }
    }
    expect(invoked).toBe(32);
  });
});
