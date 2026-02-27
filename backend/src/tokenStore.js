import fs from "node:fs/promises";
import path from "node:path";

async function ensureFile(filePath) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, JSON.stringify({}, null, 2), "utf-8");
  }
}

export class TokenStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  async readAll() {
    await ensureFile(this.filePath);
    const raw = await fs.readFile(this.filePath, "utf-8");
    try {
      return JSON.parse(raw || "{}");
    } catch {
      return {};
    }
  }

  async writeAll(payload) {
    await ensureFile(this.filePath);
    await fs.writeFile(this.filePath, JSON.stringify(payload, null, 2), "utf-8");
  }

  async get(userId) {
    const all = await this.readAll();
    return all[userId] || null;
  }

  async set(userId, token) {
    const all = await this.readAll();
    all[userId] = token;
    await this.writeAll(all);
  }
}
