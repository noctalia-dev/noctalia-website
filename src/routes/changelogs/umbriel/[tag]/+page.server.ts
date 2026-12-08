import { loadRelease, releaseEntries } from '#lib/releases.server.js';

export const entries = () => releaseEntries('umbriel');

export const load = ({ params }: { params: { tag: string } }) => loadRelease('umbriel', params.tag);
