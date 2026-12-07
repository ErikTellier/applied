// The global setup of the integration tests (vitest.config.int.ts), run once before every test
// file: the test database dropped and created again, then migrated, so each run starts empty.
import { migrate } from '../../src/database/database.migrate.js';
import { connect, developmentSettings, testSettings } from './test-database.harness.js';

/**
 * setup
 *
 * Returns: once the test database is new and migrated
 * Purpose: Vitest's globalSetup (its named export setup)
 */
export async function setup(): Promise<void> {
  const name = testSettings().database.replaceAll('"', '""');
  const admin = await connect(developmentSettings());

  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.destroy();
  }

  const test = await connect(testSettings());

  try {
    await migrate(test);
  } finally {
    await test.destroy();
  }
}
