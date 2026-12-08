import {
    JayElement,
    element as e,
    dynamicText as dt,
    type HtmlContent,
    dynamicHtml as dh,
    RenderElement,
    ReferencesManager,
    dynamicElement as de,
    forEach,
    ConstructContext,
    childComp,
    RenderElementOptions,
    JayContract,
    adoptText,
    adoptElement,
    childCompHydrate,
    hydrateForEach,
    adoptDynamicElement,
} from '@jay-framework/runtime';
import { makeHeadlessInstanceComponent } from '@jay-framework/stack-client-runtime';
import {
    RichCardViewState,
    RichCardRefs,
    RichCardInteractiveViewState,
    RichCardRepeatedRefs,
} from '../rich-card/rich-card.jay-contract';
import { richCard } from '../rich-card/rich-card';

export interface NoteOfSectionOfPageWithHtmlContentProjectionViewState {
    id: string;
    text: HtmlContent;
}

export interface SectionOfPageWithHtmlContentProjectionViewState {
    id: string;
    body: HtmlContent;
    notes: Array<NoteOfSectionOfPageWithHtmlContentProjectionViewState>;
}

export interface PageWithHtmlContentProjectionViewState {
    intro: HtmlContent;
    sections: Array<SectionOfPageWithHtmlContentProjectionViewState>;
}

export interface PageWithHtmlContentProjectionElementRefs {
    ar0: RichCardRefs;
    sections: {
        ar0: RichCardRepeatedRefs;
    };
}

export type PageWithHtmlContentProjectionSlowViewState = {};
export type PageWithHtmlContentProjectionFastViewState = PageWithHtmlContentProjectionViewState;
export type PageWithHtmlContentProjectionInteractiveViewState =
    PageWithHtmlContentProjectionViewState;

export type PageWithHtmlContentProjectionElement = JayElement<
    PageWithHtmlContentProjectionViewState,
    PageWithHtmlContentProjectionElementRefs
>;
export type PageWithHtmlContentProjectionElementRender = RenderElement<
    PageWithHtmlContentProjectionViewState,
    PageWithHtmlContentProjectionElementRefs,
    PageWithHtmlContentProjectionElement
>;
export type PageWithHtmlContentProjectionElementPreRender = [
    PageWithHtmlContentProjectionElementRefs,
    PageWithHtmlContentProjectionElementRender,
];
export type PageWithHtmlContentProjectionContract = JayContract<
    PageWithHtmlContentProjectionViewState,
    PageWithHtmlContentProjectionElementRefs,
    PageWithHtmlContentProjectionSlowViewState,
    PageWithHtmlContentProjectionFastViewState,
    PageWithHtmlContentProjectionInteractiveViewState
>;

// Hydrate inline template for headless component: rich-card #0
type _HeadlessRichCard0Element = JayElement<RichCardInteractiveViewState, RichCardRefs>;
type _HeadlessRichCard0ElementRender = RenderElement<
    RichCardInteractiveViewState,
    RichCardRefs,
    _HeadlessRichCard0Element
>;
type _HeadlessRichCard0ElementPreRender = [RichCardRefs, _HeadlessRichCard0ElementRender];

function _headlessRichCard0HydrateRender(
    options?: RenderElementOptions,
): _HeadlessRichCard0ElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S3/0', {}, [
                adoptText((vs) => vs.title, 'S3/0/0'),
                adoptElement('S3/0/1', {}, [dh((vs) => vs.body)]),
            ]),
        ) as _HeadlessRichCard0Element;
    return [refManager.getPublicAPI() as RichCardRefs, render];
}
const _HeadlessRichCard0Adopt = makeHeadlessInstanceComponent(
    _headlessRichCard0HydrateRender,
    richCard,
    (dataIds) => [...dataIds, 'rich-card:AR0'].toString(),
);

// Inline template for headless component: rich-card #1
type _HeadlessRichCard1Element = JayElement<RichCardInteractiveViewState, RichCardRefs>;
type _HeadlessRichCard1ElementRender = RenderElement<
    RichCardInteractiveViewState,
    RichCardRefs,
    _HeadlessRichCard1Element
>;
type _HeadlessRichCard1ElementPreRender = [RichCardRefs, _HeadlessRichCard1ElementRender];

function _headlessRichCard1Render(
    options?: RenderElementOptions,
): _HeadlessRichCard1ElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withRootContext(viewState, refManager, () =>
            e('article', {}, [
                e('h2', {}, [dt((vs) => vs.title)]),
                e('div', {}, [dh((vs) => vs.body)]),
            ]),
        ) as _HeadlessRichCard1Element;
    return [refManager.getPublicAPI() as RichCardRefs, render];
}

const _HeadlessRichCard1 = makeHeadlessInstanceComponent(
    _headlessRichCard1Render,
    richCard,
    (dataIds) => [...dataIds, 'rich-card:AR0'].toString(),
);

// Hydrate inline template for headless component: rich-card #2
type _HeadlessRichCard2Element = JayElement<RichCardInteractiveViewState, RichCardRefs>;
type _HeadlessRichCard2ElementRender = RenderElement<
    RichCardInteractiveViewState,
    RichCardRefs,
    _HeadlessRichCard2Element
>;
type _HeadlessRichCard2ElementPreRender = [RichCardRefs, _HeadlessRichCard2ElementRender];

function _headlessRichCard2HydrateRender(
    options?: RenderElementOptions,
): _HeadlessRichCard2ElementPreRender {
    const [refManager, []] = ReferencesManager.for(options, [], [], [], []);
    const render = (viewState) =>
        ConstructContext.withHydrationChildContext(viewState, refManager, () =>
            adoptElement('S4/0', {}, [dh((vs) => vs.body)]),
        ) as _HeadlessRichCard2Element;
    return [refManager.getPublicAPI() as RichCardRefs, render];
}
const _HeadlessRichCard2 = makeHeadlessInstanceComponent(
    _headlessRichCard2HydrateRender,
    richCard,
    'S0/0/rich-card:AR0',
);

export function hydrate(
    rootElement: Element,
    options?: RenderElementOptions,
): PageWithHtmlContentProjectionElementPreRender {
    const [notesRefManager, []] = ReferencesManager.for(options, [], [], [], []);
    const [sectionsRefManager, [refAr0]] = ReferencesManager.for(options, [], [], [], ['ar0'], {
        notes: notesRefManager,
    });
    const [refManager, [refAr02]] = ReferencesManager.for(options, [], [], ['ar0'], [], {
        sections: sectionsRefManager,
    });
    const render = (viewState: PageWithHtmlContentProjectionViewState) =>
        ConstructContext.withHydrationRootContext(viewState, refManager, rootElement, () =>
            adoptDynamicElement('S0/0', {}, [
                adoptElement('S0/0/0', {}, [dh((vs) => vs.intro)]),
                hydrateForEach(
                    (vs: PageWithHtmlContentProjectionViewState) => vs.sections,
                    'id',
                    'S0/0/1',
                    (vs1: SectionOfPageWithHtmlContentProjectionViewState) => [
                        adoptElement('S1/0', {}, [dh((vs1) => vs1.body)]),
                        adoptDynamicElement('S1/1', {}, [
                            hydrateForEach(
                                (vs1: SectionOfPageWithHtmlContentProjectionViewState) => vs1.notes,
                                'id',
                                'S1/1/0',
                                (vs2: NoteOfSectionOfPageWithHtmlContentProjectionViewState) => [
                                    adoptElement('S1/1/0', {}, [dh((vs2) => vs2.text)]),
                                ],
                                (vs2: NoteOfSectionOfPageWithHtmlContentProjectionViewState) => {
                                    return e('li', {}, [dh((vs2) => vs2.text)]);
                                },
                            ),
                        ]),
                        childCompHydrate(
                            _HeadlessRichCard0Adopt,
                            (vs1: SectionOfPageWithHtmlContentProjectionViewState) => ({
                                cardId: vs1.id,
                            }),
                            'S3/0',
                            refAr0(),
                        ),
                    ],
                    (vs1: SectionOfPageWithHtmlContentProjectionViewState) => {
                        return e('section', {}, [
                            e('div', { class: 'body' }, [dh((vs1) => vs1.body)]),
                            de('ul', {}, [
                                forEach(
                                    (vs1: SectionOfPageWithHtmlContentProjectionViewState) =>
                                        vs1.notes,
                                    (
                                        vs2: NoteOfSectionOfPageWithHtmlContentProjectionViewState,
                                    ) => {
                                        return e('li', {}, [dh((vs2) => vs2.text)]);
                                    },
                                    'id',
                                ),
                            ]),
                            childComp(
                                _HeadlessRichCard1,
                                (vs1: SectionOfPageWithHtmlContentProjectionViewState) => ({
                                    cardId: vs1.id,
                                }),
                                refAr0(),
                            ),
                        ]);
                    },
                ),
                childCompHydrate(
                    _HeadlessRichCard2,
                    (vs: PageWithHtmlContentProjectionViewState) => ({ cardId: 'top' }),
                    'S4/0',
                    refAr02(),
                ),
            ]),
        ) as PageWithHtmlContentProjectionElement;
    return [refManager.getPublicAPI() as PageWithHtmlContentProjectionElementRefs, render];
}
