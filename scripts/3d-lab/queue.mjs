import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Waits for a free place, so that at most `slots` test browsers run at once on
 * this computer. Resolves with a function that gives the place back.
 */
export async function browserSlot(slots = 3, waitMs = 120_000) {
  const folder = path.join(os.tmpdir(), 'kern-browser');
  fs.mkdirSync(folder, { recursive: true });
  const start = Date.now();
  while (Date.now() - start < waitMs) {
    for (let i = 0; i < slots; i++) {
      const file = path.join(folder, `slot-${i}`);
      try {
        if (Date.now() - fs.statSync(file).mtimeMs > 120_000) fs.rmSync(file); // left behind by a crash
      } catch {
        /* free */
      }
      try {
        fs.closeSync(fs.openSync(file, 'wx'));
        const release = () => fs.rmSync(file, { force: true });
        process.on('exit', release);
        return release;
      } catch {
        /* taken */
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return () => {};
}
