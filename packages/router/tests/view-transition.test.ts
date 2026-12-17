// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  createMemoryHistory,
  createRouter,
  Link,
  type RouteDefinition,
} from '../src/index';

describe('View Transitions API integration in @sea/router', () => {
  it('invokes document.startViewTransition when viewTransition option is enabled and supported', async () => {
    let transitionCallbackRan = false;
    const startViewTransitionMock = vi.fn((cb: () => void) => {
      transitionCallbackRan = true;
      cb();
      return {
        finished: Promise.resolve(),
        ready: Promise.resolve(),
        updateCallbackDone: Promise.resolve(),
        skipTransition: () => {},
      };
    });

    (window.document as unknown as { startViewTransition?: unknown }).startViewTransition =
      startViewTransitionMock;

    try {
      const routes: RouteDefinition[] = [
        { path: '/', component: () => document.createElement('div') },
        { path: '/about', component: () => document.createElement('div') },
      ];

      const router = createRouter({
        routes,
        history: createMemoryHistory('/'),
        interceptLinks: false,
        window,
      });

      await router.navigate('/about', { viewTransition: true });

      expect(startViewTransitionMock).toHaveBeenCalledTimes(1);
      expect(transitionCallbackRan).toBe(true);
      expect(router.currentRoute().location.pathname).toBe('/about');
      router.dispose();
    } finally {
      delete (window.document as unknown as { startViewTransition?: unknown })
        .startViewTransition;
    }
  });

  it('defaults to startViewTransition when router is configured with viewTransition: true', async () => {
    const startViewTransitionMock = vi.fn((cb: () => void) => {
      cb();
      return {};
    });

    (window.document as unknown as { startViewTransition?: unknown }).startViewTransition =
      startViewTransitionMock;

    try {
      const routes: RouteDefinition[] = [
        { path: '/', component: () => document.createElement('div') },
        { path: '/dashboard', component: () => document.createElement('div') },
      ];

      const router = createRouter({
        routes,
        history: createMemoryHistory('/'),
        interceptLinks: false,
        window,
        viewTransition: true,
      });

      await router.navigate('/dashboard');
      expect(startViewTransitionMock).toHaveBeenCalledTimes(1);
      expect(router.currentRoute().location.pathname).toBe('/dashboard');

      // Opt-out per navigation
      await router.navigate('/', { viewTransition: false });
      expect(startViewTransitionMock).toHaveBeenCalledTimes(1); // unchanged
      expect(router.currentRoute().location.pathname).toBe('/');
      router.dispose();
    } finally {
      delete (window.document as unknown as { startViewTransition?: unknown })
        .startViewTransition;
    }
  });

  it('falls back gracefully when document.startViewTransition is not supported', async () => {
    delete (window.document as unknown as { startViewTransition?: unknown })
      .startViewTransition;

    const routes: RouteDefinition[] = [
      { path: '/', component: () => document.createElement('div') },
      { path: '/help', component: () => document.createElement('div') },
    ];

    const router = createRouter({
      routes,
      history: createMemoryHistory('/'),
      interceptLinks: false,
      window,
      viewTransition: true,
    });

    // Should complete cleanly without error
    const ok = await router.navigate('/help');
    expect(ok).toBe(true);
    expect(router.currentRoute().location.pathname).toBe('/help');
    router.dispose();
  });

  it('passes viewTransition option through Link click', async () => {
    const startViewTransitionMock = vi.fn((cb: () => void) => {
      cb();
      return {};
    });

    (document as unknown as { startViewTransition?: unknown }).startViewTransition =
      startViewTransitionMock;

    try {
      const routes: RouteDefinition[] = [
        { path: '/', component: () => document.createElement('div') },
        { path: '/settings', component: () => document.createElement('div') },
      ];

      const router = createRouter({
        routes,
        history: createMemoryHistory('/'),
        interceptLinks: false,
        setAsActive: true,
      });

      const a = Link({ to: '/settings', viewTransition: true, children: 'Settings' });
      expect(a.getAttribute('viewTransition')).toBeNull(); // not rendered as attribute

      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));

      // Wait a microtask tick for async navigate
      await Promise.resolve();

      expect(startViewTransitionMock).toHaveBeenCalledTimes(1);
      expect(router.currentRoute().location.pathname).toBe('/settings');

      router.dispose();
    } finally {
      delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
    }
  });

  it('suppresses Snapshot capture failed rejections on ViewTransition ready/finished promises', async () => {
    const startViewTransitionMock = vi.fn((cb: () => void) => {
      cb();
      return {
        ready: Promise.reject(
          new DOMException(
            'Transition was aborted because of invalid state. Snapshot capture failed',
            'InvalidStateError'
          )
        ),
        updateCallbackDone: Promise.reject(new Error('aborted')),
        finished: Promise.reject(
          new DOMException(
            'Transition was aborted because of invalid state. Snapshot capture failed',
            'InvalidStateError'
          )
        ),
      };
    });

    (window.document as unknown as { startViewTransition?: unknown }).startViewTransition =
      startViewTransitionMock;

    try {
      const routes: RouteDefinition[] = [
        { path: '/', component: () => document.createElement('div') },
        { path: '/docs', component: () => document.createElement('div') },
      ];

      const router = createRouter({
        routes,
        history: createMemoryHistory('/'),
        interceptLinks: false,
        window,
        viewTransition: true,
      });

      const ok = await router.navigate('/docs');
      await Promise.resolve();
      expect(ok).toBe(true);
      expect(router.currentRoute().location.pathname).toBe('/docs');
      expect((window as unknown as { __seaIsTransitioning?: boolean }).__seaIsTransitioning).toBe(false);
      router.dispose();
    } finally {
      delete (window.document as unknown as { startViewTransition?: unknown })
        .startViewTransition;
    }
  });
});
