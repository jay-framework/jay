import { HTMLElementProxy } from '@jay-framework/runtime';
import { ReactElement } from 'react';
import { Jay4ReactElementProps, eventsFor, mimicJayElement } from '@jay-framework/4-react';

export interface ItemOfStringLiteralEscapingViewState {
    id: string;
    name: string;
}

export interface StringLiteralEscapingViewState {
    title: string;
    items: Array<ItemOfStringLiteralEscapingViewState>;
}

export interface StringLiteralEscapingElementRefs {
    nameInput: HTMLElementProxy<StringLiteralEscapingViewState, HTMLInputElement>;
}

export interface StringLiteralEscapingElementProps extends Jay4ReactElementProps<StringLiteralEscapingViewState> {}

export function reactRender({
    vs,
    context,
}: StringLiteralEscapingElementProps): ReactElement<StringLiteralEscapingElementProps, any> {
    return (
        <div>
            <p>{vs.title}</p>
            <span>the product's \ "name"</span>
            <img src="/a.jpg" alt={'the product\'s \\ "image"'} />
            <div data-label={"product's \\ path"} style={{ font: "12px 'Open Sans'" }}>
                {vs.title}
            </div>
            <input {...eventsFor(context, 'nameInput')} value={"it's \\ value"} />
            <div data-label={`${vs.title}\'s \\ label`} />
            <div data-label={`${vs.title}\`s label`} />
            <div data-path="C:\dir" data-quote='say "hi"' />
            <span>use &lt;b&gt; for bold &amp; more</span>
            <input value={`${vs.title}\'s \\ v`} />
            <span>{vs.title}'s \ `x</span>
            <div data-amp={'a &amp; b'} />
            <p style={{ font: '12px "Open Sans"', quotes: '"\\201C"' }}>quoted style</p>
            <span>first line second line</span>
            <div title="first line second line" />
            <ul>
                {vs.items.map((vs1: ItemOfStringLiteralEscapingViewState) => {
                    const cx1 = context.child(vs1.id, vs1);
                    return (
                        <li key={vs1.id} data-label={"item's \\ label"}>
                            <span>the item's \ name</span>
                            <span>{vs1.name}</span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

export const render = mimicJayElement(reactRender);
