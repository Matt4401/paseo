import { readFile } from "node:fs/promises";
import type { z } from "zod";
import { writePrivateFileAtomic } from "../../private-files.js";

export interface PrivateJsonFile<T> {
  read(): Promise<T>;
  update(change: (current: T) => T): Promise<void>;
}

/** A 0600 JSON file. Updates read the whole file and write it back, so they run one at a time. */
export function createPrivateJsonFile<T>(options: {
  filePath: string;
  schema: z.ZodType<T>;
  empty: T;
}): PrivateJsonFile<T> {
  const { filePath, schema, empty } = options;
  let queue: Promise<unknown> = Promise.resolve();

  function serialized<R>(task: () => Promise<R>): Promise<R> {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  async function load(): Promise<T> {
    let raw: string;
    try {
      raw = await readFile(filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty;
      throw error;
    }
    // The parser's own message can echo a secret from the file, so it is left out of the error.
    try {
      return schema.parse(JSON.parse(raw));
    } catch {
      throw new Error(`Cannot read ${filePath}: the file is not valid.`);
    }
  }

  return {
    read: () => serialized(load),
    update: (change) =>
      serialized(async () => {
        const next = change(await load());
        await writePrivateFileAtomic(filePath, `${JSON.stringify(next, null, 2)}\n`);
      }),
  };
}

export function applySecretUpdates(
  current: Readonly<Record<string, string>>,
  updates: Readonly<Record<string, string | null>>,
): Record<string, string> {
  const next = new Map(Object.entries(current));
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) next.delete(key);
    else next.set(key, value);
  }
  return Object.fromEntries(next);
}
