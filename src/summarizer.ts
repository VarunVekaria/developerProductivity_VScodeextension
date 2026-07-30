import OpenAI from "openai";
import { CommitDetail } from "./github";

export interface EngineerSummary {
  name: string;
  summary: string;
  highlights: string[];
}

export interface AwaySummary {
  overview: string;
  engineers: EngineerSummary[];
}

/** The raw shape returned by the model, before we reconcile names back to logins. */
interface RawEngineer {
  id: number;
  name: string;
  summary: string;
  highlights: string[];
}

interface RawSummary {
  overview: string;
  engineers: RawEngineer[];
}

const SCHEMA = {
  type: "object",
  properties: {
    overview: {
      type: "string",
      description: "2-3 sentence overview of everything that happened across the repo.",
    },
    engineers: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: {
            type: "integer",
            description:
              "The numeric id of the engineer, copied exactly from the 'id' given in that section header.",
          },
          name: {
            type: "string",
            description: "The engineer's GitHub login, exactly as given in the input.",
          },
          summary: {
            type: "string",
            description:
              "A short narrative paragraph of what this engineer worked on, written for a teammate catching up.",
          },
          highlights: {
            type: "array",
            items: { type: "string" },
            description: "2-5 bullet points of the most notable changes.",
          },
        },
        required: ["id", "name", "summary", "highlights"],
        additionalProperties: false,
      },
    },
  },
  required: ["overview", "engineers"],
  additionalProperties: false,
};

const MAX_PATCH_CHARS = 1200;
const MAX_FILES_PER_COMMIT = 12;

/** Distinct author logins in first-seen order — the canonical join keys. */
export function orderedAuthors(commits: CommitDetail[]): string[] {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const c of commits) {
    if (!seen.has(c.authorLogin)) {
      seen.add(c.authorLogin);
      order.push(c.authorLogin);
    }
  }
  return order;
}

/**
 * Map each engineer the model returned back to a real author login. Prefer the
 * numeric id we handed it; fall back to a normalized (case/whitespace-insensitive)
 * name match. Guarantees `name` is a canonical login so the panel can join on it.
 */
export function reconcileEngineers(
  authors: string[],
  engineers: RawEngineer[]
): EngineerSummary[] {
  const byNormalized = new Map<string, string>();
  for (const login of authors) {
    byNormalized.set(login.toLowerCase().trim(), login);
  }

  return engineers.map((e) => {
    let canonical: string | undefined;
    if (Number.isInteger(e.id) && e.id >= 0 && e.id < authors.length) {
      canonical = authors[e.id];
    }
    if (!canonical) {
      canonical = byNormalized.get((e.name ?? "").toLowerCase().trim());
    }
    return {
      name: canonical ?? e.name,
      summary: e.summary,
      highlights: e.highlights,
    };
  });
}

function buildPrompt(sinceIso: string, commits: CommitDetail[], authors: string[]): string {
  const byAuthor = new Map<string, CommitDetail[]>();
  for (const c of commits) {
    if (!byAuthor.has(c.authorLogin)) {
      byAuthor.set(c.authorLogin, []);
    }
    byAuthor.get(c.authorLogin)!.push(c);
  }

  const sections: string[] = [];
  authors.forEach((author, id) => {
    const authorCommits = byAuthor.get(author) ?? [];
    const commitBlocks = authorCommits.map((c) => {
      const files = c.files
        .slice(0, MAX_FILES_PER_COMMIT)
        .map((f) => {
          let line = `  - ${f.filename} (${f.status}, +${f.additions}/-${f.deletions})`;
          if (f.patch) {
            line += `\n    patch excerpt:\n${f.patch.slice(0, MAX_PATCH_CHARS)}`;
          }
          return line;
        })
        .join("\n");
      const extra =
        c.files.length > MAX_FILES_PER_COMMIT
          ? `\n  ...and ${c.files.length - MAX_FILES_PER_COMMIT} more files`
          : "";
      return `commit ${c.sha.slice(0, 8)} (${c.date})\nmessage: ${c.message}\nfiles:\n${files}${extra}`;
    });
    sections.push(`## Engineer (id: ${id}): ${author}\n\n${commitBlocks.join("\n\n")}`);
  });

  return [
    `A developer is returning to work and wants to catch up on what happened in their GitHub repository since ${sinceIso}.`,
    `Below are the commits grouped by engineer, with commit messages and file-level diffs.`,
    `Write a catch-up briefing: for each engineer, a short narrative summary ("X refactored the auth flow and fixed two race conditions in the queue worker") plus highlight bullets. Focus on intent and impact, not file-by-file mechanics. For each engineer set "id" to the numeric id in that section header, and keep "name" exactly equal to the login given after it.`,
    ``,
    sections.join("\n\n"),
  ].join("\n");
}

export async function summarize(
  apiKey: string,
  model: string,
  sinceIso: string,
  commits: CommitDetail[]
): Promise<AwaySummary> {
  const authors = orderedAuthors(commits);
  const client = new OpenAI({ apiKey });
  const response = await client.chat.completions.create({
    model,
    response_format: {
      type: "json_schema",
      json_schema: { name: "away_summary", strict: true, schema: SCHEMA },
    },
    messages: [{ role: "user", content: buildPrompt(sinceIso, commits, authors) }],
  });

  const text = response.choices[0]?.message?.content;
  if (!text) {
    throw new Error("OpenAI returned no content.");
  }
  const raw = JSON.parse(text) as RawSummary;
  return {
    overview: raw.overview,
    engineers: reconcileEngineers(authors, raw.engineers),
  };
}
