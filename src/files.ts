import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError, messageOf } from './errors.js';

/** The folder of this package: the parent of `dist/` (or of `src/` in unit tests). */
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const VERSION: string = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version;

export function readJson<T>(file: string, what: string): T {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new UsageError(`${what} not found: ${file}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new UsageError(`${what} is not valid JSON: ${file} (${messageOf(error)})`);
  }
}

export const toJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Writes through a temporary file, so that an interrupted run never leaves half a register behind. */
export function writeText(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}

export const writeJson = (file: string, value: unknown): void => writeText(file, toJson(value));

/** The files in the data folder. */
export class DataFolder {
  constructor(readonly dir: string) {}
  path(name: string): string {
    return path.join(this.dir, name);
  }
  has(name: string): boolean {
    return existsSync(this.path(name));
  }
  /** Reads a file one of our own commands wrote. `hint` says which command that is. */
  read<T>(name: string, hint: string): T {
    if (!this.has(name)) throw new UsageError(`${name} is missing in ${this.dir}. ${hint}`);
    return readJson<T>(this.path(name), name);
  }
  readText(name: string): string {
    return readFileSync(this.path(name), 'utf8');
  }
  write(name: string, value: unknown): void {
    writeJson(this.path(name), value);
  }
  writeText(name: string, text: string): void {
    writeText(this.path(name), text);
  }
}
