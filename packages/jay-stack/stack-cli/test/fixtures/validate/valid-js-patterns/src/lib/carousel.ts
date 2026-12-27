// The shapes from the customer report (DL#286): valid code that crashed `jay-stack validate`.
const RESTING = { brand: 'resting', offset: 0 };

export function nextSlide(slides: number[]): number {
    let index = 0;
    for (;;) {
        if (slides[index] > 0 || index >= slides.length) break;
        index++;
    }
    return index;
}

export function restingBrand(): string {
    const state = { ...RESTING };
    return state.brand;
}
