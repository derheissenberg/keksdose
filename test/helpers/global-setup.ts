// Starts the fixture server for the acceptance run, unless one is already running
// (for example from "npm run fixture" in another terminal).
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { CONTROL, PORT, REPO } from './kit.js';

let child: ChildProcess | undefined;

async function healthy(): Promise<boolean> {
  try {
    return (await fetch(`${CONTROL}/health`)).ok;
  } catch {
    return false;
  }
}

export async function setup(): Promise<void> {
  if (await healthy()) return;
  child = spawn(process.execPath, [path.join(REPO, 'fixtures/site/server.mjs')], { stdio: 'inherit' });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await healthy()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill();
  throw new Error(`The fixture server did not come up on port ${PORT}. Is the port taken?`);
}

export async function teardown(): Promise<void> {
  child?.kill();
}
