import { afterEach, describe, it, expect, vi } from 'vitest';
import { scrollCarouselBy } from '../lib/scroll-carousel';

function stubReducedMotion(matches: boolean) {
    const matchMedia = vi.fn((query: string) => ({ matches, media: query }));
    vi.stubGlobal('matchMedia', matchMedia);
    return matchMedia;
}

function fakeTrack() {
    return { clientWidth: 300, scrollBy: vi.fn() };
}

describe('scrollCarouselBy (DL#243)', () => {
    afterEach(() => vi.unstubAllGlobals());

    it("should scroll with behavior 'instant' when reduced motion is preferred", () => {
        const matchMedia = stubReducedMotion(true);
        const el = fakeTrack();
        scrollCarouselBy(el as unknown as HTMLElement, 1);
        scrollCarouselBy(el as unknown as HTMLElement, -1);
        expect(el.scrollBy.mock.calls).toEqual([
            [{ left: 300, behavior: 'instant' }],
            [{ left: -300, behavior: 'instant' }],
        ]);
        expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
    });

    it('should scroll smoothly when no reduced-motion preference', () => {
        stubReducedMotion(false);
        const el = fakeTrack();
        scrollCarouselBy(el as unknown as HTMLElement, 1);
        expect(el.scrollBy.mock.calls).toEqual([[{ left: 300, behavior: 'smooth' }]]);
    });

    /**
     * Bug: scrollCarouselBy called globalThis.matchMedia unguarded.
     * Found in: final review of DL#243 (scroll-carousel.ts).
     * Expected: where matchMedia is undefined (jsdom, some webviews) it scrolls smoothly, the old behaviour.
     * Actual: TypeError: globalThis.matchMedia is not a function.
     */
    it("should fall back to behavior 'smooth' when matchMedia is undefined", () => {
        vi.stubGlobal('matchMedia', undefined);
        const el = fakeTrack();
        scrollCarouselBy(el as unknown as HTMLElement, 1);
        expect(el.scrollBy.mock.calls).toEqual([[{ left: 300, behavior: 'smooth' }]]);
    });
});
