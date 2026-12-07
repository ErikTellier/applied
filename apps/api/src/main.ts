// Starts the instance: the environment of the root .env, the app (its pool open), then the HTTP
// server on API_PORT.
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { loadEnv, port } from './config/env.js';

loadEnv();

const app = await NestFactory.create<NestExpressApplication>(AppModule);
// A batch of 500 changes with their texts: some hundreds of kilobytes
app.useBodyParser('json', { limit: '1mb' });
await app.listen(port('API_PORT'));
