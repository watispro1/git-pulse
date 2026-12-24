import type { Commit } from '../git/types.js';

export interface GitIdentityLike {
  name: string | null;
  email: string | null;
}

function dedupeCaseInsensitive(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const clean = raw.trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

/**
 * Rewrite commits whose author name or email matches a configured alias so
 * downstream metrics (topAuthors, busFactor, knowledge silos, file authors)
 * treat multi-email developers as one contributor. Pure.
 */
export function canonicalizeCommits(
  commits: readonly Commit[],
  authorAliases: Record<string, readonly string[]>,
): Commit[] {
  const entries = Object.entries(authorAliases);
  if (entries.length === 0) return [...commits];

  // Map lowercased alias/canonical identity -> canonical key.
  const toCanonical = new Map<string, string>();
  for (const [canonical, aliases] of entries) {
    const cleanCanonical = canonical.trim();
    if (!cleanCanonical) continue;
    toCanonical.set(cleanCanonical.toLowerCase(), cleanCanonical);
    for (const alias of aliases) {
      const cleanAlias = alias.trim();
      if (cleanAlias) toCanonical.set(cleanAlias.toLowerCase(), cleanCanonical);
    }
  }
  if (toCanonical.size === 0) return [...commits];

  // Remember a preferred display name for each canonical email when available.
  const displayNameForCanonical = new Map<string, string>();
  for (const commit of commits) {
    const matched =
      toCanonical.get(commit.email.toLowerCase()) ??
      toCanonical.get(commit.author.toLowerCase());
    if (!matched) continue;
    if (matched.includes('@')) {
      if (
        !displayNameForCanonical.has(matched) &&
        commit.email.toLowerCase() === matched.toLowerCase() &&
        commit.author
      ) {
        displayNameForCanonical.set(matched, commit.author);
      }
    } else if (!displayNameForCanonical.has(matched)) {
      displayNameForCanonical.set(matched, matched);
    }
  }

  return commits.map((commit) => {
    const canonical =
      toCanonical.get(commit.email.toLowerCase()) ??
      toCanonical.get(commit.author.toLowerCase());
    if (!canonical) return commit;

    if (canonical.includes('@')) {
      const nextAuthor = displayNameForCanonical.get(canonical) ?? commit.author;
      if (commit.email === canonical && commit.author === nextAuthor) return commit;
      return { ...commit, email: canonical, author: nextAuthor };
    }

    const nextEmail = canonical.toLowerCase();
    if (commit.author === canonical && commit.email === nextEmail) return commit;
    return { ...commit, author: canonical, email: nextEmail };
  });
}

/**
 * Expand an `--author` query (including `"me"`) across any configured alias
 * group that contains the query or git identity.
 */
export function expandAuthorQueries(
  query: string,
  identity: GitIdentityLike | null,
  authorAliases: Record<string, readonly string[]>,
): string[] {
  const seeds: string[] = [];
  if (query.trim().toLowerCase() === 'me') {
    if (identity?.email) seeds.push(identity.email);
    if (identity?.name) seeds.push(identity.name);
  } else if (query.trim()) {
    seeds.push(query.trim());
  }

  if (seeds.length === 0) return [];

  const expanded = [...seeds];
  const seedLowers = new Set(seeds.map((s) => s.toLowerCase()));

  for (const [canonical, aliases] of Object.entries(authorAliases)) {
    const group = [canonical, ...aliases].map((v) => v.trim()).filter(Boolean);
    const matchesGroup = group.some((member) => seedLowers.has(member.toLowerCase()));
    if (matchesGroup) {
      expanded.push(...group);
    }
  }

  return dedupeCaseInsensitive(expanded);
}
