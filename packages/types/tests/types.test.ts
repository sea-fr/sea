import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  defineComponent,
  type ComponentProps,
  type ComponentSlots,
  type ContextHandle,
  type EventHandler,
  type RefObject,
  type SeaComponent,
} from '@sea/types';

describe('@sea/types type helpers', () => {
  it('infers props, slots, refs, events, and context handles accurately', () => {
    interface CardProps {
      title: string;
      count?: number;
      onclick?: EventHandler<MouseEvent>;
    }
    type CardSlots = {
      default: () => Node;
      header: () => Node;
    };

    const Card = defineComponent<CardProps, CardSlots>((_props, _slots) => {
      return {} as Node;
    });

    expect(typeof Card).toBe('function');

    expectTypeOf<ComponentProps<typeof Card>>().toEqualTypeOf<CardProps>();
    expectTypeOf<ComponentSlots<typeof Card>>().toEqualTypeOf<CardSlots>();
    expectTypeOf<typeof Card>().toMatchTypeOf<SeaComponent<CardProps, CardSlots>>();
    expectTypeOf<RefObject<HTMLInputElement>>().toEqualTypeOf<{
      current: HTMLInputElement | null;
    }>();
    expectTypeOf<ContextHandle<string>>().toEqualTypeOf<{
      provide(value: string): void;
      inject(): string;
    }>();
  });
});
