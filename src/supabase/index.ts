import type { Storage } from '../contract.js';
import { createTableStorage, type ProposalStore, type Row, type Table, type TableStorageConfig } from '../table-storage.js';

// Structural type: works with supabase-js v2 without depending on it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface SupabaseLike { from(table: string): any }

function fail(op: string, table: string, error: { message?: string }): never {
  throw new Error(`sentrisk-adapter: ${op} on ${table} failed: ${error.message ?? 'unknown error'}`);
}

export function supabaseTable(client: SupabaseLike, table: string): Table {
  return {
    async count(col) {
      const { count, error } = await client.from(table).select(col, { count: 'exact', head: true }).not(col, 'is', null);
      if (error) fail('count', table, error);
      return count ?? 0;
    },
    async list({ columns, notNullColumn, offset, limit, orderBy }) {
      const { data, error } = await client.from(table).select(columns.join(','))
        .not(notNullColumn, 'is', null).order(orderBy, { ascending: true }).range(offset, offset + limit - 1);
      if (error) fail('list', table, error);
      return (data ?? []) as Row[];
    },
    async findOne(col, value, columns) {
      const { data, error } = await client.from(table).select(columns.join(',')).eq(col, value).limit(1);
      if (error) fail('findOne', table, error);
      return ((data ?? [])[0] as Row | undefined) ?? null;
    },
    async updateGuarded(keyCol, key, changes, guard) {
      let q = client.from(table).update(changes).eq(keyCol, key);
      for (const [col, val] of Object.entries(guard)) q = val === null ? q.is(col, null) : q.eq(col, val);
      const { data, error } = await q.select(keyCol);
      if (error) fail('update', table, error);
      return (data ?? []).length;
    },
  };
}

export function supabaseProposals(client: SupabaseLike, table = 'sentrisk_proposals'): ProposalStore {
  return {
    async insert(p) {
      const { data, error } = await client.from(table).insert({ ...p, status: 'pending' }).select('id').single();
      if (error) fail('insert', table, error);
      return String((data as { id: string }).id);
    },
  };
}

export type SupabaseStorageConfig = Omit<TableStorageConfig, 'table' | 'proposals'> & {
  client: SupabaseLike;
  table: string;
  proposalsTable?: string;
};

export function supabaseStorage(cfg: SupabaseStorageConfig): Storage {
  const { client, table, proposalsTable, ...rest } = cfg;
  const storage = createTableStorage({
    ...rest,
    table: supabaseTable(client, table),
    proposals: supabaseProposals(client, proposalsTable),
  });
  return { ...storage, name: 'supabase' };
}

export type { LanguageColumns, Row, Table, ProposalStore, ProposalInput } from '../table-storage.js';
