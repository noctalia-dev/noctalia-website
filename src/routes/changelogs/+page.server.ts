import { getChangelogReleases, type GithubRelease } from '#lib/releases.server.js';
import { SEO_CHANGELOG_INDEX } from '#lib/seo-pages.js';

// The index only lists releases; bodies load on each release page.
const summarize = (releases: GithubRelease[]) =>
	releases.map(({ tagName, publishedAt, prerelease }) => ({ tagName, publishedAt, prerelease }));

export async function load() {
	const [noctalia, luciole, umbriel] = await Promise.all([
		getChangelogReleases('noctalia'),
		getChangelogReleases('luciole'),
		getChangelogReleases('umbriel')
	]);
	return {
		releases: summarize(noctalia),
		lucioleReleases: summarize(luciole),
		umbrielReleases: summarize(umbriel),
		seo: SEO_CHANGELOG_INDEX
	};
}
