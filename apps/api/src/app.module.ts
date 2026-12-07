// The root module: the only place that knows every module: the connection to the database, then
// the board.
import { Module } from '@nestjs/common';
import { BoardModule } from './board/board.module.js';
import { DatabaseModule } from './database/database.module.js';

@Module({
  imports: [DatabaseModule, BoardModule],
})
export class AppModule {}
