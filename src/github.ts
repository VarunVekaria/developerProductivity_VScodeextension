import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export interface RepoRef {
  owner: string;
  repo: string;
}

export interface CommitFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

export interface CommitDetail {
  sha: string;
  message: string;
  date: string;
  authorLogin: string;
  authorName: string;
  avatarUrl?: string;
  htmlUrl: string;
  files: CommitFile[];
}

/** Parse owner/repo from the workspace folder's `origin` remote (https or ssh). */
export async function detectRepo(cwd: string): Promise<RepoRef> {
  const { stdout } = await execFileAsync("git", ["remote", "get-url", "origin"], { cwd });
  const url = stdout.trim();
  const m = url.match(/github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\/?$/);
  if (!m) {
    throw new Error(`Could not parse a GitHub repository from remote URL: ${url}`);
  }
  return { owner: m[1], repo: m[2] };
}

async function gh<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub API ${res.status} for ${path}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

interface GhCommitListItem {
  sha: string;
}

interface GhCommitDetail {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: { name: string; date: string };
  };
  author: { login: string; avatar_url: string } | null;
  files?: {
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }[];
}

/**
 * Fetch commits on the default branch since `sinceIso`, including per-commit
 * file changes. Capped at `maxCommits` detail requests.
 */
export async function fetchCommitsSince(
  token: string,
  ref: RepoRef,
  sinceIso: string,
  maxCommits: number
): Promise<CommitDetail[]> {
  const base = `/repos/${ref.owner}/${ref.repo}`;
  const list = await gh<GhCommitListItem[]>(
    token,
    `${base}/commits?since=${encodeURIComponent(sinceIso)}&per_page=100`
  );
  const shas = list.slice(0, maxCommits).map((c) => c.sha);

  const details: CommitDetail[] = [];
  const chunkSize = 5;
  for (let i = 0; i < shas.length; i += chunkSize) {
    const chunk = shas.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map((sha) => gh<GhCommitDetail>(token, `${base}/commits/${sha}`))
    );
    for (const d of results) {
      details.push({
        sha: d.sha,
        message: d.commit.message,
        date: d.commit.author.date,
        authorLogin: d.author?.login ?? d.commit.author.name,
        authorName: d.commit.author.name,
        avatarUrl: d.author?.avatar_url,
        htmlUrl: d.html_url,
        files: (d.files ?? []).map((f) => ({
          filename: f.filename,
          status: f.status,
          additions: f.additions,
          deletions: f.deletions,
          patch: f.patch,
        })),
      });
    }
  }
  return details;
}
