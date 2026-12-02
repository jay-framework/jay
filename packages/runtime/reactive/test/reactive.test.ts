import { MeasureOfChange, Reactive } from '../lib';
import { ReactiveWithTracking, ReactiveTracer } from '../lib/reactive-with-tracing';

describe('reactive', () => {
    describe('create state', () => {
        it('with a default value', () => {
            let reactive = new Reactive();
            let [state] = reactive.createSignal(12);

            expect(state()).toBe(12);
        });

        it('with a getter function', () => {
            let reactive = new Reactive();
            let [state] = reactive.createSignal(() => 12);

            expect(state()).toBe(12);
        });

        it('should support state update with a value', () => {
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            setState(13);

            expect(state()).toBe(13);
        });

        it('should support state update with a function', () => {
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            setState((x) => x + 1);

            expect(state()).toBe(13);
        });

        it('should support state update as a reaction to another state change', async () => {
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            let [state2, setState2] = reactive.createSignal(() => state() + 1);
            setState(20);

            await reactive.toBeClean();

            let res = state2();

            expect(res).toBe(21);
        });
    });

    describe('create reaction', () => {
        it('should run the reaction on creation', () => {
            const reaction = vi.fn();

            let reactive = new Reactive();
            reactive.createReaction(() => {
                reaction();
            });

            expect(reaction.mock.calls.length).toBe(1);
        });

        it('should rerun when it depends on state, and state changes', async () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [setState] = reactive.batchReactions(() => {
                let [state, setState] = reactive.createSignal(12);
                reactive.createReaction(() => {
                    reaction(state());
                });
                return [setState];
            });

            setState(13);
            await reactive.toBeClean();

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(12);
            expect(reaction.mock.calls[1][0]).toBe(13);
        });

        it('should not rerun when state it does not depends on changes', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let { setState2 } = reactive.batchReactions(() => {
                let [state, setState] = reactive.createSignal(12);
                let [state2, setState2] = reactive.createSignal(100);
                reactive.createReaction(() => {
                    reaction(state());
                });
                return { setState2 };
            });

            setState2(101);

            expect(reaction.mock.calls.length).toBe(1);
            expect(reaction.mock.calls[0][0]).toBe(12);
        });

        it('should not rerun when state it depends on is updated with the same immutable (===) value', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let { setState } = reactive.batchReactions(() => {
                let [state, setState] = reactive.createSignal(12);
                reactive.createReaction(() => {
                    reaction(state());
                });
                return { setState };
            });

            setState(12);

            expect(reaction.mock.calls.length).toBe(1);
            expect(reaction.mock.calls[0][0]).toBe(12);
        });
    });

    describe('batch reactions', () => {
        it('should batch re-calculations using the batch operation (single state)', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            reactive.createReaction(() => {
                reaction(state());
            });

            expect(reaction.mock.calls.length).toBe(1);
            reactive.batchReactions(() => {
                setState(13);
                setState(14);
                expect(reaction.mock.calls.length).toBe(1);
            });

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(12);
            expect(reaction.mock.calls[1][0]).toBe(14);
        });

        it('should run a reaction once even if multiple states it depends on are updated', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            let [state2, setState2] = reactive.createSignal(34);
            reactive.createReaction(() => {
                reaction(state() + state2());
            });

            expect(reaction.mock.calls.length).toBe(1);
            reactive.batchReactions(() => {
                setState(13);
                setState2(35);
                expect(reaction.mock.calls.length).toBe(1);
            });

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(46);
            expect(reaction.mock.calls[1][0]).toBe(48);
        });

        it('should batch re-calculations using the batch operation (multiple states)', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [a, setA] = reactive.createSignal(false);
            let [b, setB] = reactive.createSignal('abc');
            let [c, setC] = reactive.createSignal('def');
            reactive.createReaction(() => {
                reaction(a(), b(), c());
            });

            reactive.batchReactions(() => {
                setA(true);
                setB('abcde');
                setC('fghij');
            });

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(false);
            expect(reaction.mock.calls[0][1]).toBe('abc');
            expect(reaction.mock.calls[0][2]).toBe('def');
            expect(reaction.mock.calls[1][0]).toBe(true);
            expect(reaction.mock.calls[1][1]).toBe('abcde');
            expect(reaction.mock.calls[1][2]).toBe('fghij');
        });

        it('should return the value of the callback', () => {
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            reactive.createReaction(() => {
                state();
            });

            let res = reactive.batchReactions(() => {
                setState(13);
                return state();
            });

            expect(res).toBe(13);
        });

        it('should flatten out nested batchReactions', () => {
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            reactive.createReaction(() => {
                reactive.batchReactions(() => {
                    setState((_) => _ + 1);
                });
                state();
            });

            let res = reactive.batchReactions(() => {
                setState(13);
                reactive.batchReactions(() => {
                    setState(14);
                });
                setState(15);
                return state();
            });

            expect(res).toBe(15);
        });

        it('should not trigger nested flash (first from timeout, second from batch reaction)', async () => {
            let reactive = new Reactive();
            let [state1, setState1] = reactive.createSignal(12);
            let [state2, setState2] = reactive.createSignal(12);
            reactive.createReaction(() => {
                reactive.batchReactions(() => {
                    setState2(state1() + 10);
                });
            });

            setState1(13);
            await reactive.toBeClean();

            expect(state2()).toBe(23);
        });

        describe('should only run reactions that depend on updated states', () => {
            function makeReactive123() {
                let reactive = new Reactive();

                let reaction23 = 0,
                    reaction13 = 0,
                    reaction12 = 0;
                let [state1, setState1] = reactive.createSignal(12);
                let [state2, setState2] = reactive.createSignal(12);
                let [state3, setState3] = reactive.createSignal(12);
                reactive.createReaction(() => {
                    state2();
                    state3();
                    reaction23 += 1;
                });
                reactive.createReaction(() => {
                    state1();
                    state3();
                    reaction13 += 1;
                });
                reactive.createReaction(() => {
                    state1();
                    state2();
                    reaction12 += 1;
                });

                return {
                    update1: () =>
                        reactive.batchReactions(() => {
                            setState1(state1() + 1);
                        }),
                    update12: () =>
                        reactive.batchReactions(() => {
                            setState1(state1() + 1);
                            setState2(state2() + 1);
                        }),
                    update13: () =>
                        reactive.batchReactions(() => {
                            setState1(state1() + 1);
                            setState3(state3() + 1);
                        }),
                    update23: () =>
                        reactive.batchReactions(() => {
                            setState2(state2() + 1);
                            setState3(state3() + 1);
                        }),
                    data: () => ({ reaction23, reaction13, reaction12 }),
                };
            }

            it('only run reactions 12, 13, 23 when updating state 12', () => {
                let api = makeReactive123();
                api.update12();
                expect(api.data().reaction12).toBe(2);
                expect(api.data().reaction13).toBe(2);
                expect(api.data().reaction23).toBe(2);
            });

            it('only run reactions 12, 13 when updating state 1', () => {
                let api = makeReactive123();
                api.update1();
                expect(api.data().reaction12).toBe(2);
                expect(api.data().reaction13).toBe(2);
                expect(api.data().reaction23).toBe(1);
            });
        });
    });

    describe('auto batch reactions', () => {
        it('should auto batch re-calculations when not using batch operation', async () => {
            const reaction = vi.fn();
            let reactive = new Reactive();

            let [state, setState] = reactive.createSignal(12);
            let [state2, setState2] = reactive.createSignal(24);
            reactive.createReaction(() => {
                reaction(state() + state2());
            });
            setState(13);
            setState(14);
            setState2(25);

            await reactive.toBeClean();

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(36);
            expect(reaction.mock.calls[1][0]).toBe(39);
        });

        it('should flush pending auto batch re-calculations (when not using batch operation)', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();

            let [state, setState] = reactive.createSignal(12);
            let [state2, setState2] = reactive.createSignal(24);
            reactive.createReaction(() => {
                reaction(state() + state2());
            });
            setState(13);
            setState(14);
            setState2(25);

            reactive.flush();

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(36);
            expect(reaction.mock.calls[1][0]).toBe(39);
        });

        it('auto batched reactions should merge into batchReactions later call', () => {
            const reaction1 = vi.fn();
            const reaction2 = vi.fn();
            let reactive = new Reactive();

            let [state, setState] = reactive.createSignal(12);
            let [state2, setState2] = reactive.createSignal(24);
            reactive.createReaction(() => {
                reaction1(state());
            });
            reactive.createReaction(() => {
                reaction2(state2());
            });
            setState(13);

            reactive.batchReactions(() => {
                setState2(25);
            });

            expect(reaction1.mock.calls.length).toBe(2);
            expect(reaction1.mock.calls[0][0]).toBe(12);
            expect(reaction1.mock.calls[1][0]).toBe(13);
            expect(reaction2.mock.calls.length).toBe(2);
            expect(reaction2.mock.calls[0][0]).toBe(24);
            expect(reaction2.mock.calls[1][0]).toBe(25);
        });
    });

    describe('reaction ordering', () => {
        it('should run reactions in dependency order', () => {
            const reaction2 = vi.fn();
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(1);
            let [state2, setState2] = reactive.createSignal(2);
            let [state3, setState3] = reactive.createSignal(3);
            let [state4, setState4] = reactive.createSignal(10);
            reactive.createReaction(() => {
                setState2(state() + 1);
            });
            reactive.createReaction(() => {
                setState3(state2() + 1);
            });
            reactive.createReaction(() => {
                reaction2(state3() + state4());
            });

            reactive.batchReactions(() => {
                setState4(20);
                setState(4);
            });

            expect(state2()).toBe(5);
            expect(state3()).toBe(6);
            expect(reaction2.mock.calls[1][0]).toBe(26);
        });
    });

    describe('reactive measure of change', () => {
        function mkReactive() {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12, MeasureOfChange.FULL);
            let [state2, setState2] = reactive.createSignal(12, MeasureOfChange.PARTIAL);
            reactive.createReaction((measureOfChange) => {
                let num = state() + state2();
                reaction(num, measureOfChange);
                return state() + state2();
            });
            return { reactive, reaction, setState, setState2 };
        }
        it('should run initial reaction with MeasureOfChange.FULL', () => {
            const { setState, reactive, reaction } = mkReactive();

            expect(reaction.mock.calls.length).toBe(1);
            expect(reaction.mock.calls[0][1]).toBe(MeasureOfChange.FULL);
        });

        it('should pass the MeasureOfChange.Full if state with MeasureOfChange.Full is changed', () => {
            const { setState, reactive, reaction } = mkReactive();

            reactive.batchReactions(() => {
                setState(22);
            });

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[1][0]).toBe(34);
            expect(reaction.mock.calls[1][1]).toBe(MeasureOfChange.FULL);
        });

        it('should pass the MeasureOfChange.Partial if state with MeasureOfChange.Partial is changed', () => {
            const { setState2, reactive, reaction } = mkReactive();

            reactive.batchReactions(() => {
                setState2(22);
            });

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[1][0]).toBe(34);
            expect(reaction.mock.calls[1][1]).toBe(MeasureOfChange.PARTIAL);
        });

        it('should pass the MeasureOfChange.Full if states with both MeasureOfChange.Partial and MeasureOfChange.Full are changed', () => {
            const { setState, setState2, reactive, reaction } = mkReactive();

            reactive.batchReactions(() => {
                setState(22);
                setState2(22);
            });

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[1][0]).toBe(44);
            expect(reaction.mock.calls[1][1]).toBe(MeasureOfChange.FULL);
        });
    });

    describe('recalculate reaction dependencies on each reaction run', () => {
        const A = 'A';
        const B = 'B';
        function mkReactive() {
            let reactive = new Reactive();
            let [ABSwitch, setABSwitch] = reactive.createSignal('A');
            let [stateA1, setStateA1] = reactive.createSignal(10);
            let [stateA2, setStateA2] = reactive.createSignal(12);
            let [stateB1, setStateB1] = reactive.createSignal(110);
            let [stateB2, setStateB2] = reactive.createSignal(112);
            let [result, setResult] = reactive.createSignal(0);
            let [numberOfReactionRuns, setNumberOfReactionRuns] = reactive.createSignal(0);
            reactive.createReaction((measureOfChange) => {
                if (ABSwitch() === 'A') setResult(stateA1() + stateA2());
                else setResult(stateB1() + stateB2());
                setNumberOfReactionRuns((_) => _ + 1);
            });
            return {
                reactive,
                result,
                setABSwitch,
                setStateA1,
                setStateA2,
                setStateB1,
                setStateB2,
                numberOfReactionRuns,
            };
        }

        it('should run the A switch (validate setup)', () => {
            let { reactive, result, setABSwitch, setStateA1, setStateA2, numberOfReactionRuns } =
                mkReactive();

            reactive.batchReactions(() => {
                setABSwitch(A);
                setStateA1(3);
                setStateA2(6);
            });

            expect(result()).toBe(9);
            expect(numberOfReactionRuns()).toBe(2);
        });

        it('should rerun the reaction when A state is updated', () => {
            let { reactive, result, setABSwitch, setStateA1, setStateA2, numberOfReactionRuns } =
                mkReactive();

            reactive.batchReactions(() => {
                setABSwitch(A);
                setStateA1(3);
                setStateA2(6);
            });

            reactive.batchReactions(() => {
                setStateA1(5);
            });

            expect(result()).toBe(11);
            expect(numberOfReactionRuns()).toBe(3);
        });

        it('should not rerun the reaction when B states are updated after running for A switch', () => {
            let {
                reactive,
                result,
                setABSwitch,
                setStateA1,
                setStateA2,
                setStateB1,
                setStateB2,
                numberOfReactionRuns,
            } = mkReactive();

            reactive.batchReactions(() => {
                setABSwitch(A);
                setStateA1(3);
                setStateA2(6);
            });

            reactive.batchReactions(() => {
                setStateB1(13);
                setStateB2(16);
            });

            expect(result()).toBe(9);
            expect(numberOfReactionRuns()).toBe(2);
        });

        it('should rerun the reaction when changing to B switch', () => {
            let {
                reactive,
                result,
                setABSwitch,
                setStateA1,
                setStateA2,
                setStateB1,
                setStateB2,
                numberOfReactionRuns,
            } = mkReactive();

            reactive.batchReactions(() => {
                setABSwitch(A);
                setStateA1(3);
                setStateA2(6);
            });

            reactive.batchReactions(() => {
                setABSwitch(B);
                setStateB1(13);
                setStateB2(16);
            });

            expect(result()).toBe(29);
            expect(numberOfReactionRuns()).toBe(3);
        });

        it('should not rerun the reaction when changing to B switch and then updating A states', () => {
            let {
                reactive,
                result,
                setABSwitch,
                setStateA1,
                setStateA2,
                setStateB1,
                setStateB2,
                numberOfReactionRuns,
            } = mkReactive();

            reactive.batchReactions(() => {
                setABSwitch(A);
                setStateA1(3);
                setStateA2(6);
            });

            reactive.batchReactions(() => {
                setABSwitch(B);
                setStateB1(13);
                setStateB2(16);
            });

            reactive.batchReactions(() => {
                setStateA1(23);
                setStateA2(26);
            });

            expect(result()).toBe(29);
            expect(numberOfReactionRuns()).toBe(3);
        });
    });

    describe('disable reactive', () => {
        it('should not run reactions when disabled', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            reactive.createReaction(() => {
                reaction(state());
            });

            expect(reaction.mock.calls.length).toBe(1);
            reactive.disable();
            reactive.batchReactions(() => {
                setState(13);
                expect(reaction.mock.calls.length).toBe(1);
            });

            expect(reaction.mock.calls.length).toBe(1);
            expect(reaction.mock.calls[0][0]).toBe(12);
        });

        it('should run reactions once enabled', () => {
            const reaction = vi.fn();
            let reactive = new Reactive();
            let [state, setState] = reactive.createSignal(12);
            reactive.createReaction(() => {
                reaction(state());
            });

            expect(reaction.mock.calls.length).toBe(1);
            reactive.disable();
            reactive.batchReactions(() => {
                setState(13);
                expect(reaction.mock.calls.length).toBe(1);
            });
            reactive.enable();

            expect(reaction.mock.calls.length).toBe(2);
            expect(reaction.mock.calls[0][0]).toBe(12);
            expect(reaction.mock.calls[1][0]).toBe(13);
        });
    });

    describe('reactive pairing', () => {
        it(`without enabling pairing, when A pulls from B. B batch sets B state. expecting to not run A reactions`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(1);

            const A = new ReactiveWithTracking('A', runOrder);
            const [a1, setA1] = A.createSignal('');
            A.createReaction(() => {
                setA1(`The B reactive Value is - ${b1()}`);
            });
            await A.toBeClean();
            await B.toBeClean();

            expect(a1()).toBe('The B reactive Value is - 1');

            B.batchReactions(() => {
                setB1(4);
            });

            expect(a1()).toBe('The B reactive Value is - 1');
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'A - createSignal A1',
                'A - I: (B1) -> (A1) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'B - batch: -> (B1) --> ()',
                'B - flush!!!',
                'B - flush end',
            ]);
        });

        it(`A pulls from B. B batch sets B state. expecting to run A reactions`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(1);

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal('');
            A.createReaction(() => {
                setA1(`The B reactive Value is - ${b1()}`);
            });
            await A.toBeClean();
            await B.toBeClean();

            expect(a1()).toBe('The B reactive Value is - 1');

            B.batchReactions(() => {
                setB1(4);
            });

            expect(a1()).toBe('The B reactive Value is - 4');
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'A - createSignal A1',
                'A - I: (B1) -> (A1) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'B - batch: -> (B1) --> (A - I)',
                'B - flush!!!',
                '  A - flush!!!',
                '    A - I: (B1) -> (A1) --> ()',
                '  A - flush end',
                'B - flush end',
            ]);
        });

        it(`A uses B. A batch, B batch sets B state. expecting to flush B on B batch end`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(1);
            const [b2, setB2] = B.createSignal('the length is 1');
            B.createReaction(() => {
                setB2(`the length is ${b1()}`);
            });

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal([1, 2, 3]);
            const [a2, setA2] = A.createSignal('');
            A.createReaction(() => {
                setA2(`${JSON.stringify(a1())} - ${b2()}`);
            });
            await A.toBeClean();
            await B.toBeClean();

            A.batchReactions(() => {
                setA1([1, 2, 3, 4]);
                B.batchReactions(() => {
                    setB1(a1().length);
                });
            });

            expect(a2()).toBe('[1,2,3,4] - the length is 4');
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'B - createSignal B2',
                'B - I: (B1) -> (B2) --> ()',
                'A - createSignal A1',
                'A - createSignal A2',
                'A - I: (A1,B2) -> (A2) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'A - batch: -> (A1) --> (A - I)',
                'A, B - batch: -> (B1) --> (B - I)',
                'B - flush!!!',
                '  B - I: (B1) -> (B2) --> (A - I)',
                'B - flush end',
                'A - flush!!!',
                '  A - I: (A1,B2) -> (A2) --> ()',
                'A - flush end',
            ]);
        });

        it(`A uses B. A reaction sets B state without B Batch. expecting B to flush async then flush A again`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(3);
            const [b2, setB2] = B.createSignal('the length is 3');
            B.createReaction(() => {
                setB2(`the length is ${b1()}`);
            });

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal([1, 2, 3]);
            const [a2, setA2] = A.createSignal('');
            A.createReaction(() => {
                setB1(a1().length);
            });
            A.createReaction(() => {
                setA2(`${JSON.stringify(a1())} - ${b2()}`);
            });
            await A.toBeClean();
            await B.toBeClean();

            A.batchReactions(() => {
                setA1([1, 2, 3, 4]);
            });

            // `B` was not flushed yet, so the length is 3 and not 4
            expect(b2()).toBe('the length is 3');
            expect(a2()).toBe('[1,2,3,4] - the length is 3');
            await B.toBeClean();
            expect(b2()).toBe('the length is 4');
            expect(a2()).toBe('[1,2,3,4] - the length is 4');

            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'B - createSignal B2',
                'B - I: (B1) -> (B2) --> ()',
                'A - createSignal A1',
                'A - createSignal A2',
                'A - I: (A1) -> (B1) --> ()',
                'A - II: (A1,B2) -> (A2) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'A - batch: -> (A1) --> (A - I,A - II)',
                'A - flush!!!',
                '  A - I: (A1) -> (B1) --> (B - I async)',
                '  A - II: (A1,B2) -> (A2) --> ()',
                'A - flush end',
                'B - await toBeClean!!!',
                'B - flush!!!',
                '  B - I: (B1) -> (B2) --> (A - II)',
                '  A - flush!!!',
                '    A - II: (A1,B2) -> (A2) --> ()',
                '  A - flush end',
                'B - flush end',
            ]);
        });

        it(`A pulls from B. A batch, B batch sets B state. expecting to run A reactions`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(1);

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal('');
            A.createReaction(() => {
                setA1(`The B reactive Value is - ${b1()}`);
            });
            await A.toBeClean();
            await B.toBeClean();

            expect(a1()).toBe('The B reactive Value is - 1');

            A.batchReactions(() => {
                B.batchReactions(() => {
                    setB1(4);
                });
            });

            expect(a1()).toBe('The B reactive Value is - 4');
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'A - createSignal A1',
                'A - I: (B1) -> (A1) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'A, B - batch: -> (B1) --> (A - I)',
                'B - flush!!!',
                'B - flush end',
                'A - flush!!!',
                '  A - I: (B1) -> (A1) --> ()',
                'A - flush end',
            ]);
        });

        it(`A pull from B. B batch sets B state. expecting to run A reactions`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(1);

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal('');
            A.createReaction(() => {
                setA1(`The B reactive Value is - ${b1()}`);
            });
            await A.toBeClean();
            await B.toBeClean();

            expect(a1()).toBe('The B reactive Value is - 1');

            B.batchReactions(() => {
                setB1(4);
            });

            expect(a1()).toBe('The B reactive Value is - 4');
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'A - createSignal A1',
                'A - I: (B1) -> (A1) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'B - batch: -> (B1) --> (A - I)',
                'B - flush!!!',
                '  A - flush!!!',
                '    A - I: (B1) -> (A1) --> ()',
                '  A - flush end',
                'B - flush end',
            ]);
        });

        it(`A uses B. A updates B twice with batching. B flushes twice as a result`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(3);
            const [b2, setB2] = B.createSignal(b1() + 1);
            const [b3, setB3] = B.createSignal(5);
            const [b4, setB4] = B.createSignal(b3() + 1);
            B.createReaction(() => {
                setB2(b1() + 1);
            });
            B.createReaction(() => {
                setB4(b3() + 1);
            });

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal(1);
            const [a2, setA2] = A.createSignal(b2() + 1);
            A.createReaction(() => {
                B.batchReactions(() => {
                    setB1(a1() + 1);
                });
            });
            A.createReaction(() => {
                setA2(b2() + 1);
            });
            A.createReaction(() => {
                B.batchReactions(() => {
                    setB3(a2() + 1); // this should fail and propagate to the batchReactions below
                });
            });

            await A.toBeClean();
            await B.toBeClean();

            A.batchReactions(() => {
                setA1(10);
            });
            expect(b4()).toEqual(15);
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'B - createSignal B2',
                'B - createSignal B3',
                'B - createSignal B4',
                'B - I: (B1) -> (B2) --> ()',
                'B - II: (B3) -> (B4) --> ()',
                'A - createSignal A1',
                'A - createSignal A2',
                'A - I: (A1) -> (B1) --> (B - I)',
                '  B - flush!!!',
                '    B - I: (B1) -> (B2) --> ()',
                '  B - flush end',
                'A - II: (B2) -> (A2) --> ()',
                'A - III: (A2) -> (B3) --> ()',
                '  B - flush!!!',
                '  B - flush end',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'A - batch: -> (A1) --> (A - I)',
                'A - flush!!!',
                '  A - I: (A1) -> (B1) --> (B - I)',
                '    B - flush!!!',
                '      B - I: (B1) -> (B2) --> (A - II)',
                '    B - flush end',
                '  A - II: (B2) -> (A2) --> (A - III)',
                '  A - III: (A2) -> (B3) --> (B - II)',
                '    B - flush!!!',
                '      B - II: (B3) -> (B4) --> ()',
                '    B - flush end',
                'A - flush end',
            ]);
        });

        it(`A uses B. A updates B using B batch, and expects on next reactions to have B flushed`, async () => {
            const runOrder = new ReactiveTracer();
            const B = new ReactiveWithTracking('B', runOrder);
            const [b1, setB1] = B.createSignal(3);
            const [b2, setB2] = B.createSignal('the length is 3');
            B.createReaction(() => {
                setB2(`the length is ${b1()}`);
            });

            const A = new ReactiveWithTracking('A', runOrder);
            A.enablePairing(B);
            const [a1, setA1] = A.createSignal([1, 2, 3]);
            const [a2, setA2] = A.createSignal('');
            const [a3, setA3] = A.createSignal(0);
            A.createReaction(() => {
                setA3(b1());
            });
            A.createReaction(() => {
                B.batchReactions(() => {
                    setB1(a1().length);
                });
            });
            A.createReaction(() => {
                setA2(`${JSON.stringify(a1())} - ${b2()}`);
            });

            await A.toBeClean();
            await B.toBeClean();

            A.batchReactions(() => {
                setA1([1, 2, 3, 4]);
            });

            expect(a3()).toBe(3); // not updated
            expect(b1()).toBe(4); // updated
            expect(a2()).toBe('[1,2,3,4] - the length is 4');
            expect(runOrder.log).toEqual([
                'B - createSignal B1',
                'B - createSignal B2',
                'B - I: (B1) -> (B2) --> ()',
                'A - createSignal A1',
                'A - createSignal A2',
                'A - createSignal A3',
                'A - I: (B1) -> (A3) --> ()',
                'A - II: (A1) -> (B1) --> ()',
                '  B - flush!!!',
                '  B - flush end',
                'A - III: (A1,B2) -> (A2) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'A - batch: -> (A1) --> (A - II,A - III)',
                'A - flush!!!',
                '  A - II: (A1) -> (B1) --> (A - I,B - I)',
                '    B - flush!!!',
                '      B - I: (B1) -> (B2) --> (A - III)',
                '    B - flush end',
                '  A - III: (A1,B2) -> (A2) --> ()',
                'A - flush end',
            ]);
        });

        it('should track getter of parent A reactive when read from child B reactive', async () => {
            const runOrder = new ReactiveTracer();

            const A = new ReactiveWithTracking('A', runOrder);
            const [a1, setA1] = A.createSignal(1);
            const [a2, setA2] = A.createSignal(1);

            let B: Reactive;
            let b1, setB1;
            A.createReaction(() => {
                if (!B) {
                    B = new ReactiveWithTracking('B', runOrder);
                    B.enablePairing(A);
                    [b1, setB1] = B.createSignal(1);
                    B.createReaction(() => {
                        setB1(a1() + 1);
                    });
                } else B.flush();
            });
            A.createReaction(() => {
                setA2(b1() + 1);
            });

            await A.toBeClean();
            await B.toBeClean();

            A.batchReactions(() => {
                setA1(10);
            });

            expect(b1()).toBe(11); // B follows A signals
            expect(a2()).toBe(3); // A does not follow B signals

            expect(runOrder.log).toEqual([
                'A - createSignal A1',
                'A - createSignal A2',
                'A - I: () -> () --> ()',
                '  B - createSignal B1',
                '  B - I: (A1) -> (B1) --> ()',
                'A - II: (B1) -> (A2) --> ()',
                'A - await toBeClean!!!',
                'B - await toBeClean!!!',
                'A - batch: -> (A1) --> (A - I,B - I)',
                'A - flush!!!',
                '  A - I: () -> () --> ()',
                '    B - flush!!!',
                '      B - I: (A1) -> (B1) --> ()',
                '    B - flush end',
                '  B - flush!!!',
                '  B - flush end',
                'A - flush end',
            ]);
        });
    });

    describe('flush settles backward updates (DL #242)', () => {
        afterEach(() => {
            vi.useRealTimers();
        });

        // Reaction 0 renders b; reaction 1 derives b from a. Reaction 1 sits at a
        // higher index, so its set of b is a "backward" update for reaction 0.
        function mkBackwardPair() {
            const reactive = new Reactive();
            const seen: number[] = [];
            const [a, setA] = reactive.createSignal(1);
            const [b, setB] = reactive.createSignal(0);
            reactive.createReaction(() => {
                seen.push(b());
            });
            reactive.createReaction(() => {
                setB(a() * 10);
            });
            reactive.flush();
            expect(seen).toEqual([0, 10]);
            return { reactive, seen, setA };
        }

        // Two reactions that feed each other forever once `started` is true.
        // Each reads started() first, so the dependency is tracked before any early return.
        function mkGatedCycle(reactive: Reactive) {
            const [started, setStarted] = reactive.createSignal(false);
            const [a, setA] = reactive.createSignal(0);
            const [b, setB] = reactive.createSignal(0);
            reactive.createReaction(() => {
                if (!started()) return;
                setB(a() + 1);
            });
            reactive.createReaction(() => {
                if (!started()) return;
                setA(b() + 1);
            });
            return setStarted;
        }

        /**
         * Bug: a later reaction setting a signal read by an earlier reaction is dropped in the same flush.
         * Found in: DL #242
         * Expected: reaction 0 re-runs within the batch flush and sees b = 20.
         * Actual: the backward mark is erased by the post-loop reset; reaction 0 never sees 20.
         */
        it('should re-run an earlier reaction when a later reaction sets its signal (batchReactions)', () => {
            const { reactive, seen, setA } = mkBackwardPair();

            reactive.batchReactions(() => setA(2));

            expect(seen).toEqual([0, 10, 20]);
        });

        /**
         * Bug: backward update dropped in the auto-batch (setTimeout) flush.
         * Found in: DL #242
         * Expected: after toBeClean(), reaction 0 last saw b = 30.
         * Actual: reaction 0 last saw the stale b = 10.
         */
        it('should re-run an earlier reaction when a later reaction sets its signal (auto batch)', async () => {
            const { reactive, seen, setA } = mkBackwardPair();

            setA(3);
            await reactive.toBeClean();

            expect(seen.at(-1)).toBe(30);
        });

        /**
         * Bug: backward update dropped in an explicit flush().
         * Found in: DL #242
         * Expected: after flush(), reaction 0 last saw b = 40.
         * Actual: reaction 0 last saw the stale b = 10.
         */
        it('should re-run an earlier reaction when a later reaction sets its signal (explicit flush)', () => {
            const { reactive, seen, setA } = mkBackwardPair();

            setA(4);
            reactive.flush();

            expect(seen.at(-1)).toBe(40);
        });

        /**
         * Guard (not a bug): forward-only dependencies must settle in a single pass.
         * Found in: DL #242
         * Expected: each reaction runs exactly once more; the reader sees the final value.
         * Actual: same today (green); must stay green after any fix (no extra passes).
         */
        it('should run a single pass when there are no backward marks', () => {
            const reactive = new Reactive();
            const writer = vi.fn();
            const middle = vi.fn();
            const reader = vi.fn();
            const [source, setSource] = reactive.createSignal(1);
            const [derived1, setDerived1] = reactive.createSignal(0);
            const [derived2, setDerived2] = reactive.createSignal(0);
            const [extra, setExtra] = reactive.createSignal(10);
            reactive.createReaction(() => {
                writer();
                setDerived1(source() + 1);
            });
            reactive.createReaction(() => {
                middle();
                setDerived2(derived1() + 1);
            });
            reactive.createReaction(() => {
                reader(derived2() + extra());
            });
            reactive.flush();
            writer.mockClear();
            middle.mockClear();
            reader.mockClear();

            reactive.batchReactions(() => {
                setExtra(20);
                setSource(4);
            });

            expect(writer).toHaveBeenCalledTimes(1);
            expect(middle).toHaveBeenCalledTimes(1);
            expect(reader).toHaveBeenCalledTimes(1);
            expect(reader).toHaveBeenLastCalledWith(26);
        });

        /**
         * Bug: a chain of backward updates (2 -> 1 -> 0) stops after the first link.
         * Found in: DL #242
         * Expected: reactions 2, 1, 0 each run exactly once; reaction 0 sees z = 21.
         * Actual: only reaction 2 runs; reactions 1 and 0 never see the new values.
         */
        it('should settle a converging backward chain', () => {
            const reactive = new Reactive();
            const seen0: number[] = [];
            const reaction0 = vi.fn();
            const reaction1 = vi.fn();
            const reaction2 = vi.fn();
            const [x, setX] = reactive.createSignal(1);
            const [y, setY] = reactive.createSignal(0);
            const [z, setZ] = reactive.createSignal(0);
            reactive.createReaction(() => {
                reaction0();
                seen0.push(z());
            });
            reactive.createReaction(() => {
                reaction1();
                setZ(y() + 1);
            });
            reactive.createReaction(() => {
                reaction2();
                setY(x() * 10);
            });
            reactive.flush();
            reaction0.mockClear();
            reaction1.mockClear();
            reaction2.mockClear();

            reactive.batchReactions(() => setX(2));

            expect(reaction2).toHaveBeenCalledTimes(1);
            expect(reaction1).toHaveBeenCalledTimes(1);
            expect(reaction0).toHaveBeenCalledTimes(1);
            expect(seen0.at(-1)).toBe(21);
        });

        /**
         * Bug: reactions that re-trigger each other forever stop silently with inconsistent state.
         * Found in: DL #242
         * DEPENDS ON OPEN DECISION D1 (throw after a max pass count of 100 vs other policy).
         * Expected (per DL #242's current recommendation): flush throws "did not settle after 100 passes".
         * Actual: no throw; the cycle stops after one pass.
         */
        it('should throw when reactions re-trigger each other forever', () => {
            const reactive = new Reactive();
            const setStarted = mkGatedCycle(reactive);
            reactive.flush();

            expect(() => reactive.batchReactions(() => setStarted(true))).toThrow(
                /did not settle after 100 passes/,
            );
        });

        /**
         * Bug: after the infinite-loop guard throws, the reactive must keep working.
         * Found in: DL #242
         * DEPENDS ON OPEN DECISION D1 (the guard throwing) and D3 (batchReactions stuck after a throw).
         * Expected: act 1 throws; act 2 does not throw, R runs once with 1, dirty resolves.
         * Actual: act 1 does not throw (no guard exists).
         */
        it('should stay usable after the infinite-loop guard throws', async () => {
            const reactive = new Reactive();
            const setStarted = mkGatedCycle(reactive);
            const reactionR = vi.fn();
            const [u, setU] = reactive.createSignal(0);
            reactive.createReaction(() => reactionR(u()));
            reactive.flush();
            expect(reactionR).toHaveBeenCalledTimes(1);

            expect(() => reactive.batchReactions(() => setStarted(true))).toThrow(/did not settle/);
            expect(() =>
                reactive.batchReactions(() => {
                    setStarted(false);
                    setU(1);
                }),
            ).not.toThrow();

            expect(reactionR).toHaveBeenCalledTimes(2);
            expect(reactionR).toHaveBeenLastCalledWith(1);
            await reactive.toBeClean();
        }, 1000);

        /**
         * Bug: a reaction throwing inside batchReactions leaves inBatchReactions stuck true,
         * so every later batch returns early without flushing.
         * Found in: DL #242
         * DEPENDS ON OPEN DECISION D3 (fix the stuck-after-throw bugs here or separately).
         * T = 2 in act 2 holds under both D2 options (retry thrower only, or re-run all).
         * Expected: act 2 flushes; R runs once with 1; T is retried once (T = 2); dirty resolves.
         * Actual: act 2 returns early without flushing; R = 0.
         */
        it('should flush later batches after a reaction throws inside a batch', async () => {
            const reactive = new Reactive();
            let throwsLeft = 0;
            const reactionT = vi.fn();
            const reactionR = vi.fn();
            const [g, setG] = reactive.createSignal(0);
            const [u, setU] = reactive.createSignal(0);
            // Creation order matters: T is reaction 0, R is reaction 1.
            reactive.createReaction(() => {
                reactionT(g());
                if (throwsLeft > 0) {
                    throwsLeft--;
                    throw new Error('boom');
                }
            });
            reactive.createReaction(() => reactionR(u()));
            reactive.flush();
            reactionT.mockClear();
            reactionR.mockClear();
            throwsLeft = 1;

            expect(() => reactive.batchReactions(() => setG(1))).toThrow('boom');
            expect(reactionT).toHaveBeenCalledTimes(1);
            expect(reactionR).toHaveBeenCalledTimes(0);
            expect(throwsLeft).toBe(0);

            expect(() => reactive.batchReactions(() => setU(1))).not.toThrow();
            expect(reactionR).toHaveBeenCalledTimes(1);
            expect(reactionR).toHaveBeenLastCalledWith(1);
            expect(reactionT).toHaveBeenCalledTimes(2);
            await reactive.toBeClean();
        }, 1000);

        /**
         * Bug/behaviour change: after a reaction throws, reactions that already ran in that flush
         * are re-run on the next flush even though they succeeded.
         * Found in: DL #242
         * DEPENDS ON OPEN DECISION D2 (retry only the thrower vs today's re-run-all).
         * Expected (per DL #242's current recommendation): next flush runs r1 (retry) and r2 (not yet reached), not r0.
         * Actual: r0 re-runs too (r0 = 2).
         */
        it('should retry only the throwing reaction on the next flush', () => {
            const reactive = new Reactive();
            let shouldThrow = false;
            const reaction0 = vi.fn();
            const reaction1 = vi.fn();
            const reaction2 = vi.fn();
            const [s, setS] = reactive.createSignal(0);
            reactive.createReaction(() => reaction0(s()));
            reactive.createReaction(() => {
                reaction1(s());
                if (shouldThrow) throw new Error('reaction 1 failed');
            });
            reactive.createReaction(() => reaction2(s()));
            reactive.flush();
            shouldThrow = true;
            reaction0.mockClear();
            reaction1.mockClear();
            reaction2.mockClear();

            expect(() => reactive.batchReactions(() => setS(1))).toThrow();
            expect(reaction0).toHaveBeenCalledTimes(1);
            expect(reaction1).toHaveBeenCalledTimes(1);
            expect(reaction2).toHaveBeenCalledTimes(0);

            shouldThrow = false;
            reactive.flush();
            expect(reaction0).toHaveBeenCalledTimes(1);
            expect(reaction1).toHaveBeenCalledTimes(2);
            expect(reaction2).toHaveBeenCalledTimes(1);
        });

        /**
         * Bug: a reaction throwing in the auto-batch flush leaves isAutoBatchScheduled stuck true
         * (later sets never auto-flush) and never resolves dirty (toBeClean hangs).
         * Found in: DL #242
         * DEPENDS ON OPEN DECISION D3 (fix the stuck-after-throw bugs here or separately).
         * Red today BY TIMEOUT: the first await toBeClean() never resolves (see D4).
         * Expected: act 1 throws from the timer and dirty resolves; act 2 schedules one timer,
         * which runs R once with 1 and leaves no timer pending.
         * Actual: toBeClean() hangs after act 1.
         */
        it('should keep auto-batching and resolve dirty after a reaction throws in the auto-batch flush', async () => {
            vi.useFakeTimers();
            const reactive = new Reactive();
            let shouldThrow = false;
            const reactionT = vi.fn();
            const reactionR = vi.fn();
            const [g, setG] = reactive.createSignal(0);
            const [u, setU] = reactive.createSignal(0);
            // Creation order matters: T is reaction 0, R is reaction 1.
            reactive.createReaction(() => {
                reactionT(g());
                if (shouldThrow) throw new Error('auto-batch boom');
            });
            reactive.createReaction(() => reactionR(u()));
            reactive.flush();
            reactionT.mockClear();
            reactionR.mockClear();
            shouldThrow = true;

            setG(1);
            expect(vi.getTimerCount()).toBe(1);
            expect(() => vi.runAllTimers()).toThrow('auto-batch boom');
            await reactive.toBeClean();

            shouldThrow = false;
            setU(1);
            expect(vi.getTimerCount()).toBe(1);
            vi.runAllTimers();
            expect(reactionR).toHaveBeenCalledTimes(1);
            expect(reactionR).toHaveBeenLastCalledWith(1);
            expect(vi.getTimerCount()).toBe(0);
        }, 1000);
    });
});
