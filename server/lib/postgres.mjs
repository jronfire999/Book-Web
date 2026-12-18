// PostgreSQL adapter foundation for Supabase.
// Configure DATABASE_URL with the Supabase connection pooler.
// All database methods are asynchronous.
import pg from 'pg';

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required for the Supabase PostgreSQL adapter.');
}

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 3),
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  ssl: { rejectUnauthorized: true },
  allowExitOnIdle: true,
});

pool.on('error', (error) => {
  console.error('[postgres] idle client error:', error.message);
});

const TABLES_WITHOUT_ID = new Set(['user_books', 'collection_books', 'shelf_books', 'settings']);

function shouldReturnId(sql) {
  const match = sql.trim().match(/^INSERT\s+INTO\s+[\"`]?([a-z_][a-z0-9_]*)/i);
  return Boolean(match && !TABLES_WITHOUT_ID.has(match[1].toLowerCase()));
}

function postgresPlaceholders(sql) {
  let out = '';
  let index = 0;
  let quote = null;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (quote) {
      out += ch;
      if (ch === quote && sql[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
    } else if (ch === '?') {
      index += 1;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

export async function query(sql, ...params) {
  return pool.query(postgresPlaceholders(sql), params);
}

export async function all(sql, ...params) {
  return (await query(sql, ...params)).rows;
}

export async function get(sql, ...params) {
  return (await query(sql, ...params)).rows[0] ?? null;
}

export async function run(sql, ...params) {
  const statement = sql.trim().replace(/;$/, '');
  const insert = /^INSERT\s+/i.test(statement) && shouldReturnId(statement);
  const returning = /\bRETURNING\b/i.test(statement);
  const result = await query(
    insert && !returning ? `${statement} RETURNING id` : statement,
    ...params,
  );
  return {
    changes: result.rowCount ?? 0,
    lastInsertRowid: result.rows[0]?.id ?? null,
    rows: result.rows,
  };
}

export async function tx(callback) {
  const client = await pool.connect();
  const execute = async (sql, ...params) =>
    client.query(postgresPlaceholders(sql), params);
  const transaction = {
    query: execute,
    all: async (sql, ...params) => (await execute(sql, ...params)).rows,
    get: async (sql, ...params) => (await execute(sql, ...params)).rows[0] ?? null,
    run: async (sql, ...params) => {
      const statement = sql.trim().replace(/;$/, '');
      const insert = /^INSERT\s+/i.test(statement) && shouldReturnId(statement);
      const returning = /\bRETURNING\b/i.test(statement);
      const result = await execute(
        insert && !returning ? `${statement} RETURNING id` : statement,
        ...params,
      );
      return {
        changes: result.rowCount ?? 0,
        lastInsertRowid: result.rows[0]?.id ?? null,
        rows: result.rows,
      };
    },
  };

  try {
    await client.query('BEGIN');
    const value = await callback(transaction);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function closeDatabase() {
  await pool.end();
}
