import {
    makeJayStackComponent,
    phaseOutput,
    notFound,
    type PageProps,
    type UrlParams,
} from '@jay-framework/fullstack-component';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// DL#256 — posts come from a data file read at render time, so the two-builds test can drop an
// instance between builds (a code edit would not show: one test process caches the page module).
function posts(): string[] {
    const file = path.join(process.env.TWO_BUILDS_PROJECT_ROOT ?? process.cwd(), 'posts.json');
    return JSON.parse(readFileSync(file, 'utf8'));
}

interface PostParams extends UrlParams {
    slug: string;
}

export const page = makeJayStackComponent()
    .withProps<PageProps>()
    .withLoadParams<PostParams>(async function* () {
        yield posts().map((slug) => ({ slug }));
    })
    .withSlowlyRender(async (props: PageProps & PostParams) => {
        if (!posts().includes(props.slug)) return notFound();
        return phaseOutput({ slug: props.slug }, {});
    });
