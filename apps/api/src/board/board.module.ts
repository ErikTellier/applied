// The board as a Nest module: its routes, reading and changing the board through the pool of
// DatabaseModule, and its baker.
import { Module } from '@nestjs/common';
import { BoardBaker } from './board.baker.js';
import { BoardController } from './board.controller.js';

/**
 * BoardModule
 *
 * Usage:  imported once by AppModule, after DatabaseModule (its DataSource).
 * Fields: none
 */
@Module({
  controllers: [BoardController],
  providers: [BoardBaker],
})
export class BoardModule {}
