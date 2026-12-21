// Fixture for DL#279: never compiled, only scanned as text.
export function interactive(props: any, refs: any) {
    refs.product.title.exec$((el) => el.focus());
    refs.summary.title.exec$((el) => el.focus());
}
