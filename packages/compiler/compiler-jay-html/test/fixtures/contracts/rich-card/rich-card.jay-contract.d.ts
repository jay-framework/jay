import { JayContract, type HtmlContent } from '@jay-framework/runtime';

export interface RichCardViewState {
    title: string;
    body: HtmlContent;
}

export type RichCardSlowViewState = Pick<RichCardViewState, 'title' | 'body'>;

export type RichCardFastViewState = {};

export type RichCardInteractiveViewState = {};

export interface RichCardRefs {}

export interface RichCardRepeatedRefs {}

export interface RichCardProps {
    cardId: string;
}

export type RichCardContract = JayContract<
    RichCardViewState,
    RichCardRefs,
    RichCardSlowViewState,
    RichCardFastViewState,
    RichCardInteractiveViewState,
    RichCardProps
>;
