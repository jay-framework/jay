import { CounterElementRefs, render } from '../counter/generated-element-main-trusted';
import { makeJayComponent, Props } from '@jay-framework/component';

export interface LabelProps {
    text: string;
}

function LabelComponent({ text }: Props<LabelProps>, refs: CounterElementRefs) {
    return {
        render: () => ({ count: text().length }),
    };
}

export const Label = makeJayComponent(render, LabelComponent);
