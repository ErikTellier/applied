// Creates the database of the end-to-end tests (POSTGRES_DB, given by servers.ts) when it is
// missing, connecting to the server's maintenance database. The API migrates it on start.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT_ENV = fileURLToPath(new URL('../../../.env', import.meta.url));

if (existsSync(ROOT_ENV)) {
  process.loadEnvFile(ROOT_ENV);
}

const name = process.env['POSTGRES_DB'];

if (!name) {
  throw new Error('POSTGRES_DB is required');
}

const client = new pg.Client({
  host: process.env['POSTGRES_HOST'],
  port: Number(process.env['POSTGRES_PORT']),
  user: process.env['POSTGRES_USER'],
  password: process.env['POSTGRES_PASSWORD'],
  database: 'postgres',
});

await client.connect();

try {
  const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);

  if (found.rowCount === 0) {
    await client.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
  }
} finally {
  await client.end();
}
