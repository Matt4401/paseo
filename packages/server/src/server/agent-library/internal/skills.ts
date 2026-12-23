import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import type { ImportableSkill, LibrarySkill } from "@getpaseo/protocol/agent-library";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

const SKILL_FILE = "SKILL.md";
// The name becomes a directory name, and Claude and Codex both read it as an identifier.
const SkillNameSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const FrontmatterSchema = z.object({
  name: SkillNameSchema,
  description: z.string().trim().min(1),
});

export class InvalidSkillError extends Error {
  constructor(public readonly reason: string) {
    super(`Invalid skill: ${reason}`);
    this.name = "InvalidSkillError";
  }
}

export class LibrarySkillNotFoundError extends Error {
  constructor(public readonly skillName: string) {
    super(`Skill '${skillName}' is not in the library.`);
    this.name = "LibrarySkillNotFoundError";
  }
}

export class LibrarySkillExistsError extends Error {
  constructor(public readonly skillName: string) {
    super(`Skill '${skillName}' is already in the library.`);
    this.name = "LibrarySkillExistsError";
  }
}

export function parseSkill(content: string): LibrarySkill {
  const frontmatter = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)?.[1];
  if (frontmatter === undefined) {
    throw new InvalidSkillError("SKILL.md must start with a frontmatter block.");
  }
  let fields: unknown;
  try {
    fields = parseYaml(frontmatter);
  } catch {
    throw new InvalidSkillError("the frontmatter is not valid YAML.");
  }
  const parsed = FrontmatterSchema.safeParse(fields);
  if (!parsed.success) {
    throw new InvalidSkillError(
      "the frontmatter needs a description and a name made of lowercase letters, digits, '-' or '_'.",
    );
  }
  return { name: parsed.data.name, description: parsed.data.description };
}

export interface SkillStore {
  list(): Promise<LibrarySkill[]>;
  read(name: string): Promise<string>;
  /** Writes SKILL.md and keeps the skill's other files. `create` refuses a name already taken. */
  save(input: { content: string; create: boolean }): Promise<LibrarySkill>;
  delete(name: string): Promise<void>;
  listImportable(): Promise<ImportableSkill[]>;
  /** Copies a whole skill directory that `listImportable` reported. */
  import(sourcePath: string): Promise<LibrarySkill>;
  /** Copies the named skills under `targetDir`. */
  copyTo(names: readonly string[], targetDir: string): Promise<void>;
}

export function createSkillStore(options: {
  directory: string;
  importRoots: readonly string[];
}): SkillStore {
  const { directory, importRoots } = options;

  function skillDirectory(name: string): string {
    if (!SkillNameSchema.safeParse(name).success) throw new LibrarySkillNotFoundError(name);
    return path.join(directory, name);
  }

  async function read(name: string): Promise<string> {
    try {
      return await readFile(path.join(skillDirectory(name), SKILL_FILE), "utf8");
    } catch (error) {
      if (isMissing(error)) throw new LibrarySkillNotFoundError(name);
      throw error;
    }
  }

  async function list(): Promise<LibrarySkill[]> {
    const found = await scanSkills(directory);
    return found.map(({ name, description }) => ({ name, description }));
  }

  async function listImportable(): Promise<ImportableSkill[]> {
    const taken = new Set((await list()).map((skill) => skill.name));
    const importable: ImportableSkill[] = [];
    for (const root of importRoots) {
      for (const skill of await scanSkills(root)) {
        if (taken.has(skill.name)) continue;
        taken.add(skill.name);
        importable.push(skill);
      }
    }
    return importable.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Builds the directory beside its destination, so a failed copy never leaves half a skill. */
  async function install(name: string, sourcePath: string): Promise<void> {
    await mkdir(directory, { recursive: true });
    const staging = path.join(directory, `.${name}.${randomUUID()}`);
    try {
      await cp(sourcePath, staging, { recursive: true, dereference: true });
      await rename(staging, skillDirectory(name));
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  return {
    list,
    read,
    listImportable,
    save: async ({ content, create }) => {
      const skill = parseSkill(content);
      const exists = (await list()).some((entry) => entry.name === skill.name);
      if (create && exists) throw new LibrarySkillExistsError(skill.name);
      if (!create && !exists) throw new LibrarySkillNotFoundError(skill.name);
      const target = skillDirectory(skill.name);
      await mkdir(target, { recursive: true });
      const staging = path.join(target, `.${SKILL_FILE}.${randomUUID()}`);
      await writeFile(staging, content);
      await rename(staging, path.join(target, SKILL_FILE));
      return skill;
    },
    delete: async (name) => {
      await read(name);
      await rm(skillDirectory(name), { recursive: true });
    },
    import: async (sourcePath) => {
      const skill = (await listImportable()).find((entry) => entry.path === sourcePath);
      if (!skill) throw new InvalidSkillError(`${sourcePath} cannot be imported.`);
      await install(skill.name, sourcePath);
      return { name: skill.name, description: skill.description };
    },
    copyTo: async (names, targetDir) => {
      await mkdir(targetDir, { recursive: true });
      for (const name of names) {
        await read(name);
        await cp(skillDirectory(name), path.join(targetDir, name), { recursive: true });
      }
    },
  };
}

/** Valid skills directly under `root`. Directories without a readable SKILL.md are left out. */
async function scanSkills(root: string): Promise<ImportableSkill[]> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
  const skills: ImportableSkill[] = [];
  for (const entry of names.sort()) {
    if (entry.startsWith(".")) continue;
    const skillPath = path.join(root, entry);
    try {
      skills.push({
        ...parseSkill(await readFile(path.join(skillPath, SKILL_FILE), "utf8")),
        path: skillPath,
      });
    } catch (error) {
      if (!(error instanceof InvalidSkillError) && !isMissing(error)) throw error;
    }
  }
  return skills;
}

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}
