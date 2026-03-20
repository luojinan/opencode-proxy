import { config } from "./config";
import { logger } from "./logger";

interface Project {
  id: string;
  name: string;
  path: string;
  [key: string]: unknown;
}

export async function listProjects(): Promise<Project[]> {
  try {
    const res = await fetch(`${config.upstreamBase}/project`);
    if (!res.ok) {
      throw new Error(`Failed to list projects: ${res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    logger.error("Failed to list projects", { error: String(err) });
    throw err;
  }
}

export async function getCurrentProject(): Promise<Project> {
  try {
    const res = await fetch(`${config.upstreamBase}/project/current`);
    if (!res.ok) {
      throw new Error(`Failed to get current project: ${res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    logger.error("Failed to get current project", { error: String(err) });
    throw err;
  }
}
