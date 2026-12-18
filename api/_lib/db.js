const { neon } = require('@neondatabase/serverless');

let tableReady = false;

function getDb() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    throw new Error('尚未設定 Neon 資料庫連線 (DATABASE_URL / POSTGRES_URL)');
  }
  return neon(url);
}

async function ensureUsersTable(sql) {
  if (tableReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
  tableReady = true;
}

module.exports = { getDb, ensureUsersTable };
