import pg from 'pg';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pool = new pg.Pool({
  connectionString: 'postgresql://saveaction:saveaction_dev@localhost:5432/saveaction',
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(__dirname, '..', 'drizzle');
const migrations = readMigrationFiles({ migrationsFolder });

try {
  await pool.query('CREATE SCHEMA IF NOT EXISTS "drizzle"');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash TEXT NOT NULL,
      created_at BIGINT
    )
  `);

  const existing = await pool.query('SELECT hash FROM "drizzle"."__drizzle_migrations"');
  const existingHashes = new Set(existing.rows.map((r: { hash: string }) => r.hash));

  for (const m of migrations) {
    if (existingHashes.has(m.hash)) {
      console.log(`  Already recorded: ${m.hash.slice(0, 16)}...`);
    } else {
      await pool.query(
        'INSERT INTO "drizzle"."__drizzle_migrations" (hash, created_at) VALUES ($1, $2)',
        [m.hash, m.folderMillis]
      );
      console.log(`  Added: ${m.hash.slice(0, 16)}...`);
    }
  }
  console.log('Done!');
} finally {
  await pool.end();
}
