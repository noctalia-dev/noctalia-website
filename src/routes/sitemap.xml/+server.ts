import type { RequestHandler } from './$types';
import { getRegistryPlugins } from '#lib/plugins-registry.server.js';
import { getAllBlogPosts } from '#lib/blog.js';
import { getChangelogReleases } from '#lib/releases.server.js';
import { SITE_ORIGIN } from '#lib/site-constants.js';

export const prerender = true;

const STATIC_PAGES = [
	{ path: '/',             priority: '1.0', changefreq: 'weekly' },
	{ path: '/shell',        priority: '0.9', changefreq: 'weekly' },
	{ path: '/umbriel',      priority: '0.9', changefreq: 'weekly' },
	{ path: '/luciole',      priority: '0.8', changefreq: 'weekly' },
	{ path: '/greeter',      priority: '0.8', changefreq: 'weekly' },
	{ path: '/plugins',      priority: '0.9', changefreq: 'daily'  },
	{ path: '/palettes',     priority: '0.8', changefreq: 'weekly' },
	{ path: '/blog',         priority: '0.8', changefreq: 'weekly' },
	{ path: '/changelogs',   priority: '0.7', changefreq: 'weekly' },
	{ path: '/contributors', priority: '0.5', changefreq: 'monthly'},
	{ path: '/ethos',        priority: '0.3', changefreq: 'yearly' },
	{ path: '/privacy',      priority: '0.3', changefreq: 'yearly' },
];

function url(loc: string, opts: { lastmod?: string; changefreq: string; priority: string }) {
	return [
		'\t<url>',
		`\t\t<loc>${loc}</loc>`,
		opts.lastmod ? `\t\t<lastmod>${opts.lastmod}</lastmod>` : '',
		`\t\t<changefreq>${opts.changefreq}</changefreq>`,
		`\t\t<priority>${opts.priority}</priority>`,
		'\t</url>',
	].filter(Boolean).join('\n');
}

export const GET: RequestHandler = async () => {
	const [plugins, posts, releases, lucioleReleases, umbrielReleases] = await Promise.all([
		getRegistryPlugins(),
		getAllBlogPosts(),
		getChangelogReleases(),
		getChangelogReleases('luciole'),
		getChangelogReleases('umbriel')
	]);

	const entries = [
		...STATIC_PAGES.map((p) => url(`${SITE_ORIGIN}${p.path}`, p)),
		...plugins.map((p) =>
			url(`${SITE_ORIGIN}/plugins/${p.source}/${p.id}`, {
				lastmod: p.updatedAt ? new Date(p.updatedAt * 1000).toISOString().slice(0, 10) : undefined,
				changefreq: 'monthly',
				priority: '0.7',
			})
		),
		...posts.map((p) =>
			url(`${SITE_ORIGIN}/blog/${p.slug}`, {
				lastmod: p.publishedAt,
				changefreq: 'yearly',
				priority: '0.6',
			})
		),
		...releases.map((release) =>
			url(`${SITE_ORIGIN}/changelogs/${encodeURIComponent(release.tagName)}`, {
				lastmod: release.publishedAt.slice(0, 10),
				changefreq: 'yearly',
				priority: '0.6'
			})
		),
		...lucioleReleases.map((release) =>
			url(`${SITE_ORIGIN}/changelogs/luciole/${encodeURIComponent(release.tagName)}`, {
				lastmod: release.publishedAt.slice(0, 10),
				changefreq: 'yearly',
				priority: '0.6'
			})
		),
		...umbrielReleases.map((release) =>
			url(`${SITE_ORIGIN}/changelogs/umbriel/${encodeURIComponent(release.tagName)}`, {
				lastmod: release.publishedAt.slice(0, 10),
				changefreq: 'yearly',
				priority: '0.6'
			})
		)
	];

	const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>`;

	return new Response(xml, {
		headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'max-age=3600' },
	});
};
