// The board as a Nest module: its route, reading the squares through the pool of DatabaseModule.
import { Module } from '@nestjs/common';
import { BoardController } from './board.controller.js';

/**
 * BoardModule
 *
 * Usage:  imported once by AppModule, after DatabaseModule (its DataSource).
 * Fields: none
 */
@Module({
  controllers: [BoardController],
})
export class BoardModule {}
