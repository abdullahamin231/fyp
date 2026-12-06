/**
 * The few GitHub REST reads ingestion needs, with the workspace's own token.
 * https://docs.github.com/en/rest/pulls/pulls
 */

export interface GithubCommit {
  sha: string;
  message: string;
  /** When the commit was made (committer date); absent from older callers. */
  date?: string;
}

const PER_PAGE = 100;
/** A PR with more commits than this is linked from its title, branch and body plus the first pages. */
const MAX_PAGES = 3;

async function githubGet(token: string, path: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(`https://api.github.com${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
  });
  if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
  return response.json();
}

async function paged<T>(token: string, path: string, fetchImpl: typeof fetch): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const batch = (await githubGet(token, `${path}${sep}per_page=${PER_PAGE}&page=${page}`, fetchImpl)) as T[];
    out.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return out;
}

export async function pullRequestCommits(
  token: string,
  repo: string,
  number: number,
  fetchImpl: typeof fetch = fetch,
): Promise<GithubCommit[]> {
  const rows = await paged<{ sha: string; commit: { message: string; committer?: { date?: string } } }>(token, `/repos/${repo}/pulls/${number}/commits`, fetchImpl);
  return rows.map((row) => ({ sha: row.sha, message: row.commit.message, date: row.commit.committer?.date }));
}

/** Open pull requests, in the same shape a `pull_request` webhook carries. */
export async function openPullRequests(token: string, repo: string, fetchImpl: typeof fetch = fetch): Promise<Record<string, unknown>[]> {
  return paged<Record<string, unknown>>(token, `/repos/${repo}/pulls?state=open`, fetchImpl);
}

/**
 * Pull requests closed or merged, and updated since `since`. GitHub lists them
 * newest update first, so paging stops at the first older one. The list has no
 * `merged` flag, which a webhook does carry, so it is derived from `merged_at`.
 */
export async function recentlyClosedPullRequests(
  token: string,
  repo: string,
  since: Date,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const path = `/repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=${PER_PAGE}&page=${page}`;
    const batch = (await githubGet(token, path, fetchImpl)) as Record<string, unknown>[];
    for (const pr of batch) {
      if (!(Date.parse(String(pr.updated_at)) >= since.getTime())) return out;
      out.push({ ...pr, merged: Boolean(pr.merged_at) });
    }
    if (batch.length < PER_PAGE) break;
  }
  return out;
}

/**
 * File paths a pull request changes (Rule 3). Capped at `MAX_PAGES` pages of 100,
 * so a larger change is judged on its first 300 files.
 * https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files
 */
export async function pullRequestFiles(token: string, repo: string, number: number, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const rows = await paged<{ filename: string }>(token, `/repos/${repo}/pulls/${number}/files`, fetchImpl);
  return rows.map((row) => row.filename);
}
