// The options of the connection to PostgreSQL through TypeORM: where and as whom (the POSTGRES_*
// variables of the environment), and how every session behaves. Used by the Nest module, the
// seed command and the integration tests alike.
import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions.js';
import { port, text } from '../config/env.js';

// What the instance calls itself in pg_stat_activity
const APPLICATION_NAME = 'applied';

// How long a connection may take to open
const CONNECT_TIMEOUT_MS = 5_000;

/**
 * DatabaseSettings
 *
 * Usage:  where and as whom to connect to PostgreSQL.
 * Fields: host, port, user, password, database: as their POSTGRES_* variables
 */
export interface DatabaseSettings {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

/**
 * databaseSettings
 *
 * Args:    none
 * Returns: the settings of the POSTGRES_* variables; throws when one is missing or invalid
 */
export function databaseSettings(): DatabaseSettings {
  return {
    host: text('POSTGRES_HOST'),
    port: port('POSTGRES_PORT'),
    user: text('POSTGRES_USER'),
    password: text('POSTGRES_PASSWORD'),
    database: text('POSTGRES_DB'),
  };
}

/**
 * dataSourceOptions
 *
 * Args:    settings: where and as whom to connect
 * Returns: the options of a TypeORM DataSource on PostgreSQL
 * Purpose: one pool, every session in UTC, the schema written by migrations only (never
 * synchronized from the entities)
 */
export function dataSourceOptions(settings: DatabaseSettings): PostgresDataSourceOptions {
  return {
    type: 'postgres',
    host: settings.host,
    port: settings.port,
    username: settings.user,
    password: settings.password,
    database: settings.database,
    applicationName: APPLICATION_NAME,
    extra: { options: '-c TimeZone=UTC' },
    connectTimeoutMS: CONNECT_TIMEOUT_MS,
    synchronize: false,
    migrationsRun: false,
    installExtensions: false,
    logging: false,
  };
}
