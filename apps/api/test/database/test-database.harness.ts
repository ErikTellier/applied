// The test database: <POSTGRES_DB>_test, next to the development database, reached with the
// settings of the root .env (the process environment wins). Shared by the integration tests and
// their global setup (int.setup.ts).
import { DataSource } from 'typeorm';
import { loadEnv } from '../../src/config/env.js';
import {
  dataSourceOptions,
  databaseSettings,
  type DatabaseSettings,
} from '../../src/database/database.config.js';

// The development database's name, suffixed: the tests never touch the development data
const TEST_SUFFIX = '_test';

/**
 * developmentSettings
 *
 * Returns: the settings of the development database, as the instance reads them
 */
export function developmentSettings(): DatabaseSettings {
  loadEnv();

  return databaseSettings();
}

/**
 * testSettings
 *
 * Returns: the settings of the test database, where every integration test connects
 */
export function testSettings(): DatabaseSettings {
  const settings = developmentSettings();

  return { ...settings, database: settings.database + TEST_SUFFIX };
}

/**
 * connect
 *
 * Args:    settings: the database to open
 * Returns: the open data source; throws a message saying to start the database when it cannot
 * connect
 */
export async function connect(settings: DatabaseSettings): Promise<DataSource> {
  const dataSource = new DataSource(dataSourceOptions(settings));

  try {
    await dataSource.initialize();
  } catch (error) {
    throw new Error('test database: cannot connect (is it up? pnpm infra)', { cause: error });
  }

  return dataSource;
}
