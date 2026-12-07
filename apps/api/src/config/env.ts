// The environment of the instance: the root .env loaded once (the shell's variables winning),
// and its variables read and checked. A missing or invalid one stops the startup.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The root .env: four folders up from src/config/env.ts as from dist/config/env.js
const ENV_FILE = fileURLToPath(new URL('../../../../.env', import.meta.url));

const MAX_PORT = 65_535;

/**
 * loadEnv
 *
 * Args:    none
 * Returns: nothing; the variables of the root .env are in process.env
 * Purpose: reads the root .env if there is one; a variable already set is never overridden
 */
export function loadEnv(): void {
  if (existsSync(ENV_FILE)) {
    process.loadEnvFile(ENV_FILE);
  }
}

/**
 * text
 *
 * Args:    name: the variable
 * Returns: its value; throws when it is missing or empty
 */
export function text(name: string): string {
  const value = process.env[name];

  if (value === undefined || value === '') {
    throw new Error(`${name} is required (see .env.example)`);
  }

  return value;
}

/**
 * port
 *
 * Args:    name: the variable
 * Returns: its value as a port; throws when it is missing or not 1-65535
 */
export function port(name: string): number {
  const value = Number(text(name));

  if (!Number.isInteger(value) || value < 1 || value > MAX_PORT) {
    throw new Error(`${name} is not a port: ${String(process.env[name])}`);
  }

  return value;
}
