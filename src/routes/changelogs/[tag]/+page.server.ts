import { loadRelease, releaseEntries } from '#lib/releases.server.js';

export const entries = () => releaseEntries('noctalia');

export const load = ({ params }: { params: { tag: string } }) => loadRelease('noctalia', params.tag);
