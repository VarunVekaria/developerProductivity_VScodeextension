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
        required: ["name", "summary", "highlights"],
        additionalProperties: false,
      },
    },
  },
  required: ["overview", "engineers"],
  additionalProperties: false,
};

const MAX_PATCH_CHARS = 1200;
const MAX_FILES_PER_COMMIT = 12;

function buildPrompt(sinceIso: string, commits: CommitDetail[]): string {
  const byAuthor = new Map<string, CommitDetail[]>();
  for (const c of commits) {
    const key = c.authorLogin;
    if (!byAuthor.has(key)) {
      byAuthor.set(key, []);
    }
    byAuthor.get(key)!.push(c);
  }

  const sections: string[] = [];
  for (const [author, authorCommits] of byAuthor) {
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
    sections.push(`## Engineer: ${author}\n\n${commitBlocks.join("\n\n")}`);
  }

  return [
    `A developer is returning to work and wants to catch up on what happened in their GitHub repository since ${sinceIso}.`,
    `Below are the commits grouped by engineer, with commit messages and file-level diffs.`,
    `Write a catch-up briefing: for each engineer, a short narrative summary ("X refactored the auth flow and fixed two race conditions in the queue worker") plus highlight bullets. Focus on intent and impact, not file-by-file mechanics. Keep the engineer "name" field exactly equal to the login given in each section header.`,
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
  const client = new OpenAI({ apiKey });
  const response = await client.chat.completions.create({
    model,
    response_format: {
      type: "json_schema",
      json_schema: { name: "away_summary", strict: true, schema: SCHEMA },
    },
    messages: [{ role: "user", content: buildPrompt(sinceIso, commits) }],
  });

  const text = response.choices[0]?.message?.content;
  if (!text) {
    throw new Error("OpenAI returned no content.");
  }
  return JSON.parse(text) as AwaySummary;
}
