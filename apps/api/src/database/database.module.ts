// The connection to PostgreSQL as a Nest module: TypeORM's pool, opened at startup with the
// POSTGRES_* variables of the environment, then the migrations applied and an empty board written
// when there is none.
import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { dataSourceOptions, databaseSettings } from './database.config.js';
import { ensureBoard } from '../board/board.store.js';
import { migrate } from './database.migrate.js';

// How many times the startup retries a refused connection, and how long it waits in between
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_000;

/**
 * DatabaseModule
 *
 * Usage:  imported once by AppModule. Opens the pool at startup (one that cannot open stops
 * it), applies the migrations before the server listens (a failed one stops it) and makes
 * TypeORM's DataSource injectable everywhere.
 * Fields:
 *   - dataSource: the open pool, the migrations run on it
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        ...dataSourceOptions(databaseSettings()),
        autoLoadEntities: true,
        retryAttempts: RETRY_ATTEMPTS,
        retryDelay: RETRY_DELAY_MS,
      }),
    }),
  ],
})
export class DatabaseModule implements OnModuleInit {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * onModuleInit
   *
   * Args:    none
   * Returns: once the database is up to date and holds a board (an empty one when none was
   * seeded); throws what migrate throws, which stops the startup
   */
  async onModuleInit(): Promise<void> {
    await migrate(this.dataSource);
    await ensureBoard(this.dataSource);
  }
}
