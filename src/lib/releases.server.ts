import { error } from '@sveltejs/kit';
import { githubFetch } from '#lib/github.server.js';
import { seoChangelogRelease } from '#lib/seo.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface GithubRelease {
	tagName: string;
	name: string;
	publishedAt: string;
	htmlUrl: string;
	body: string;
	prerelease: boolean;
}

/**
 * Last-known-good snapshot of `getAllReleases()`, committed to the repo and refreshed
 * on every successful fetch. The changelog page and RSS feed are fully prerendered at
 * build time, so if the GitHub API is down or unreachable during a build there's no
 * request to retry later - this file is what keeps the changelog from silently going
 * empty. Update it by running a successful build with network access.
 *
 * Resolved from process.cwd() rather than import.meta.url: this module gets bundled by
 * Vite into .svelte-kit/output, where import.meta.url would point at the bundled chunk
 * instead of the source tree. The build/dev/prerender process always runs from the
 * project root, so process.cwd() reliably lands on the checked-in source file.
 */
export type ReleaseRepo = 'noctalia' | 'luciole' | 'umbriel';

const CACHE_FILES: Record<ReleaseRepo, string> = {
	noctalia: join(process.cwd(), 'src/lib/data/releases-cache.json'),
	luciole: join(process.cwd(), 'src/lib/data/releases-luciole-cache.json'),
	umbriel: join(process.cwd(), 'src/lib/data/releases-umbriel-cache.json')
};

const releasesCache: Partial<Record<ReleaseRepo, { releases: GithubRelease[]; timestamp: number }>> = {};

const CACHE_TTL = 60 * 60 * 1000;

function readDiskCache(repo: ReleaseRepo): GithubRelease[] {
	try {
		const parsed = JSON.parse(readFileSync(CACHE_FILES[repo], 'utf-8'));
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function writeDiskCache(repo: ReleaseRepo, releases: GithubRelease[]): void {
	try {
		mkdirSync(dirname(CACHE_FILES[repo]), { recursive: true });
		writeFileSync(CACHE_FILES[repo], JSON.stringify(releases, null, '\t') + '\n', 'utf-8');
	} catch (err) {
		// Non-fatal: worst case the on-disk snapshot goes stale, it doesn't break the build.
		console.error('Failed to persist releases cache to disk:', err);
	}
}

function mapRelease(raw: any): GithubRelease {
	return {
		tagName: typeof raw.tag_name === 'string' ? raw.tag_name : '',
		name: typeof raw.name === 'string' ? raw.name : '',
		publishedAt: typeof raw.published_at === 'string' ? raw.published_at : '',
		htmlUrl: typeof raw.html_url === 'string' ? raw.html_url : '',
		body: typeof raw.body === 'string' ? raw.body : '',
		prerelease: Boolean(raw.prerelease)
	};
}

async function fetchAllReleases(repo: ReleaseRepo): Promise<GithubRelease[]> {
	const all: GithubRelease[] = [];
	let ghPage = 1;
	let hasMore = true;
	const maxPages = 10;

	while (hasMore && ghPage <= maxPages) {
		const response = await githubFetch(
			`https://api.github.com/repos/noctalia-dev/${repo}/releases?per_page=100&page=${ghPage}`
		);

		if (!response.ok) {
			// A non-OK response here is a real failure, not end-of-pagination (GitHub signals
			// that with a 200 + empty array). Throw so the caller falls back to cached data
			// instead of silently caching a truncated/empty list as if it were current.
			throw new Error(
				`GitHub releases request failed: ${response.status} ${response.statusText}`
			);
		}

		const releases = await response.json();
		if (Array.isArray(releases)) {
			if (releases.length === 0) {
				hasMore = false;
			} else {
				// Drafts are listed for tokens with push access; never publish them.
				all.push(...releases.filter((r) => !r.draft).map(mapRelease));
				const linkHeader = response.headers.get('Link');
				hasMore = linkHeader?.includes('rel="next"') ?? releases.length === 100;
				ghPage++;
			}
		} else {
			hasMore = false;
		}
	}

	return all;
}

/**
 * Cached fetch of every GitHub release for the main repo. Shared by the home page's
 * release count and the changelog.
 *
 * Two cache layers: an in-memory TTL cache so one build doesn't hit the GitHub API more
 * than once an hour (the changelog page, the RSS feed, and the home page count all call
 * this during the same prerender crawl), and a disk-backed snapshot (see `CACHE_FILES`)
 * that survives across builds. If the live fetch fails for any reason, fall back to the
 * most recent snapshot rather than returning an empty list.
 */
export async function getAllReleases(repo: ReleaseRepo = 'noctalia'): Promise<GithubRelease[]> {
	const now = Date.now();
	const cached = releasesCache[repo];
	if (cached && now - cached.timestamp < CACHE_TTL) {
		return cached.releases;
	}
	try {
		const releases = await fetchAllReleases(repo);
		releasesCache[repo] = { releases, timestamp: now };
		writeDiskCache(repo, releases);
		return releases;
	} catch (err) {
		console.error(`Failed to fetch ${repo} GitHub releases, falling back to cached data:`, err);
		// Timestamp set to avoid hammering a down API again within this build.
		const fallback = cached?.releases ?? readDiskCache(repo);
		releasesCache[repo] = { releases: fallback, timestamp: now };
		return fallback;
	}
}

/** Noctalia's pre-v5 releases belong to the old Quickshell shell, not this changelog. */
const MIN_MAJOR_VERSION: Record<ReleaseRepo, number> = { noctalia: 5, luciole: 0, umbriel: 0 };

function majorVersion(tagName: string): number | null {
	const match = tagName.match(/^v?(\d+)\./);
	return match ? Number(match[1]) : null;
}

/** Release bodies usually open with a version heading; callers render the tag as their own heading. */
function stripLeadingReleaseHeader(body: string): string {
	return body
		.replace(/^#{1,2}\s*(?:Release\s+)?(?:(?:Noctalia|Luciole|Umbriel)\s+)?v?\d[^\n]*\r?\n?\s*/i, '')
		.trim();
}

/** GitHub's own `prerelease` flag isn't reliably set when publishing betas, so also check the tag itself. */
function isPrerelease(release: GithubRelease): boolean {
	return release.prerelease || /-(?:beta|alpha|rc)/i.test(release.tagName);
}

function prepareRelease(release: GithubRelease): GithubRelease {
	const body = stripLeadingReleaseHeader(release.body);
	return {
		...release,
		body,
		prerelease: isPrerelease(release)
	};
}

/** Releases for the public changelog: v5+ only for Noctalia, newest first, prerelease normalized, leading heading stripped. Shared by the changelog page and the RSS feed. */
export async function getChangelogReleases(repo: ReleaseRepo = 'noctalia'): Promise<GithubRelease[]> {
	return (await getAllReleases(repo))
		.filter((release) => (majorVersion(release.tagName) ?? -1) >= MIN_MAJOR_VERSION[repo])
		.map(prepareRelease)
		.sort(
			(a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
		);
}

export const PROJECTS: Record<ReleaseRepo, { name: string; base: string }> = {
	noctalia: { name: 'Noctalia', base: '/changelogs' },
	luciole: { name: 'Luciole', base: '/changelogs/luciole' },
	umbriel: { name: 'Umbriel', base: '/changelogs/umbriel' }
};

/** Shared by the Noctalia and Luciole release routes. */
export async function releaseEntries(repo: ReleaseRepo) {
	const releases = await getChangelogReleases(repo);
	return releases.map((release) => ({ tag: release.tagName }));
}

export async function loadRelease(repo: ReleaseRepo, tag: string) {
	const releases = await getChangelogReleases(repo);
	const index = releases.findIndex((item) => item.tagName === tag);
	if (index === -1) throw error(404, 'Release not found');

	const release = releases[index];
	const project = PROJECTS[repo];
	return {
		release,
		newerTag: releases[index - 1]?.tagName ?? null,
		olderTag: releases[index + 1]?.tagName ?? null,
		project,
		seo: seoChangelogRelease(release, project.name)
	};
}
