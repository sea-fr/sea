// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { renderSlot, type SlotsMap } from '@sea/dom';
import { createOwner, runWithOwner } from '@sea/reactivity';
import type { SeaComponent } from '@sea/types';
import {
  Link,
  normalizeRoutes,
  RouterView,
  createRouter,
  useCurrentRoute,
  useParams,
  useQuery,
  useRouter,
} from '../src';
import { onCleanup } from '@sea/reactivity';

describe('Phase 3: Declarative Routing & Layout Resolution', () => {
  it('normalizes declarative routes into a unified RouteManifest', () => {
    const Home: SeaComponent = () => document.createElement('div');
    const About: SeaComponent = () => document.createElement('div');
    const UserDetail: SeaComponent = () => document.createElement('div');
    const DashboardLayout: SeaComponent = () => document.createElement('div');
    const DashboardOverview: SeaComponent = () => document.createElement('div');
    const DashboardSettings: SeaComponent = () => document.createElement('div');
    const NotFound: SeaComponent = () => document.createElement('div');

    const manifest = normalizeRoutes(
      [
        { path: '/', component: Home, meta: { title: 'Home' } },
        { path: '/about', component: About },
        { path: '/users/:id', component: UserDetail },
        {
          path: '/dashboard',
          layout: DashboardLayout,
          meta: { section: 'admin' },
          children: [
            { index: true, component: DashboardOverview, meta: { tab: 'overview' } },
            { path: 'settings', component: DashboardSettings, meta: { tab: 'settings' } },
          ],
        },
      ],
      '/',
      NotFound
    );

    expect(manifest.version).toBe(1);
    expect(manifest.base).toBe('/');
    expect(manifest.notFound).toBeDefined();
    expect(manifest.notFound?.component?.kind).toBe('sync');

    // Deterministic route ordering: static > dynamic
    const paths = manifest.routes.map((r) => r.fullPath);
    expect(paths).toContain('/');
    expect(paths).toContain('/about');
    expect(paths).toContain('/dashboard');
    expect(paths).toContain('/dashboard/settings');
    expect(paths).toContain('/users/:id');

    // Layout chain verification
    const settingsRoute = manifest.routes.find((r) => r.fullPath === '/dashboard/settings')!;
    expect(settingsRoute.layoutChain.length).toBe(1);
    expect(settingsRoute.layoutChain[0]?.id).toMatch(/dashboard.*layout/);
    expect(settingsRoute.meta).toEqual({ section: 'admin', tab: 'settings' });
  });

  it('renders matching declarative components and exposes reactive hooks', async () => {
    const HomeComp: SeaComponent = () => {
      const el = document.createElement('h1');
      el.id = 'page-title';
      el.textContent = 'Home Page';
      return el;
    };

    const UserComp: SeaComponent = () => {
      const el = document.createElement('div');
      el.id = 'user-view';
      const id = useParams('id');
      const q = useQuery('tab');
      const r = useRouter();
      const route = useCurrentRoute();
      el.textContent = `User: ${id}, Tab: ${q ?? 'none'}, Base: ${r.base}, Path: ${route.location.pathname}`;
      return el;
    };

    const router = createRouter({
      initialUrl: '/users/42?tab=activity',
      routes: [
        { path: '/', component: HomeComp },
        { path: '/users/:id', component: UserComp },
      ],
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');

    runWithOwner(rootOwner, () => {
      const view = RouterView({ router });
      container.appendChild(view);
    });

    const userEl = container.querySelector('#user-view');
    expect(userEl).not.toBeNull();
    expect(userEl?.textContent).toBe('User: 42, Tab: activity, Base: /, Path: /users/42');

    // Navigate programmatically
    await router.navigate('/');
    expect(container.querySelector('#page-title')?.textContent).toBe('Home Page');
    expect(container.querySelector('#user-view')).toBeNull();

    router.dispose();
  });

  it('preserves persistent nested layout DOM and state across child navigations', async () => {
    let layoutMountCount = 0;
    let layoutInputNode: HTMLInputElement | null = null;

    const AppLayout: SeaComponent = (_props, slots?: SlotsMap) => {
      layoutMountCount++;
      const layoutDiv = document.createElement('div');
      layoutDiv.className = 'app-layout';

      const input = document.createElement('input');
      input.id = 'search-input';
      input.value = 'initial persistent query';
      layoutInputNode = input;
      layoutDiv.appendChild(input);

      const main = document.createElement('main');
      const slotAnchor = document.createComment('layout-slot');
      main.appendChild(slotAnchor);
      renderSlot(slotAnchor, slots, 'default');
      layoutDiv.appendChild(main);

      return layoutDiv;
    };

    const TabA: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'tab-a';
      div.textContent = 'Tab A Content';
      return div;
    };

    const TabB: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'tab-b';
      div.textContent = 'Tab B Content';
      return div;
    };

    const router = createRouter({
      initialUrl: '/dashboard/a',
      routes: [
        {
          path: '/dashboard',
          layout: AppLayout,
          children: [
            { path: 'a', component: TabA },
            { path: 'b', component: TabB },
          ],
        },
      ],
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');

    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(layoutMountCount).toBe(1);
    expect(container.querySelector('#tab-a')?.textContent).toBe('Tab A Content');
    expect(container.querySelector('#search-input')).toBe(layoutInputNode);

    // Modify input state in layout
    const inputEl = layoutInputNode as HTMLInputElement | null;
    if (inputEl) {
      inputEl.value = 'user typed something important';
    }

    // Navigate to sibling tab B
    await router.navigate('/dashboard/b');

    // Verify Tab B is rendered and Tab A is unmounted
    expect(container.querySelector('#tab-a')).toBeNull();
    expect(container.querySelector('#tab-b')?.textContent).toBe('Tab B Content');

    // CRITICAL: Layout must NOT have remounted and DOM state must be preserved
    expect(layoutMountCount).toBe(1);
    expect(container.querySelector('#search-input')).toBe(layoutInputNode);
    expect((container.querySelector('#search-input') as HTMLInputElement).value).toBe(
      'user typed something important'
    );

    router.dispose();
  });

  it('renders custom 404 fallback for unmatched routes', async () => {
    const router = createRouter({
      initialUrl: '/does-not-exist',
      routes: [
        { path: '/', component: () => document.createElement('div') },
      ],
      notFoundComponent: () => {
        const div = document.createElement('div');
        div.id = 'custom-404';
        div.textContent = 'Custom 404 Page';
        return div;
      },
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');

    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.querySelector('#custom-404')?.textContent).toBe('Custom 404 Page');

    router.dispose();
  });

  it('captures errors with route error boundary and provides retry reset', async () => {
    let shouldFail = true;

    const FaultyComp: SeaComponent = () => {
      if (shouldFail) {
        throw new Error('Explosion in FaultyComp');
      }
      const div = document.createElement('div');
      div.id = 'recovered';
      div.textContent = 'Recovered successfully!';
      return div;
    };

    const router = createRouter({
      initialUrl: '/broken',
      routes: [
        {
          path: '/broken',
          component: FaultyComp,
          error: ({ error, reset }) => {
            const errDiv = document.createElement('div');
            errDiv.id = 'error-boundary-view';
            const msg = document.createElement('span');
            msg.textContent = (error as Error).message;
            const btn = document.createElement('button');
            btn.id = 'retry-button';
            btn.textContent = 'Retry';
            btn.onclick = () => reset();
            errDiv.appendChild(msg);
            errDiv.appendChild(btn);
            return errDiv;
          },
        },
      ],
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');

    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.querySelector('#error-boundary-view')).not.toBeNull();
    expect(container.querySelector('#error-boundary-view span')?.textContent).toBe(
      'Explosion in FaultyComp'
    );

    // Now fix the condition and click Retry
    shouldFail = false;
    const retryBtn = container.querySelector('#retry-button') as HTMLButtonElement;
    retryBtn.click();

    expect(container.querySelector('#error-boundary-view')).toBeNull();
    expect(container.querySelector('#recovered')?.textContent).toBe('Recovered successfully!');

    router.dispose();
  });

  it('supports lazy component loaders and isReady()', async () => {
    let loaded = false;

    const router = createRouter({
      initialUrl: '/lazy',
      routes: [
        {
          path: '/lazy',
          lazy: async () => {
            loaded = true;
            return {
              default: () => {
                const div = document.createElement('div');
                div.id = 'lazy-comp';
                div.textContent = 'Lazy Loaded Content';
                return div;
              },
            };
          },
        },
      ],
    });

    expect(loaded).toBe(false);
    await router.isReady();
    expect(loaded).toBe(true);

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');

    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.querySelector('#lazy-comp')?.textContent).toBe('Lazy Loaded Content');

    router.dispose();
  });

  it('renders Link with reactive active classes, aria-current, and navigation', async () => {
    const router = createRouter({
      initialUrl: '/dashboard',
      routes: [
        { path: '/', component: () => document.createElement('div') },
        { path: '/dashboard', component: () => document.createElement('div') },
        { path: '/dashboard/settings', component: () => document.createElement('div') },
      ],
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    let linkRoot: HTMLAnchorElement | null = null;
    let linkDashboard: HTMLAnchorElement | null = null;
    let linkSettings: HTMLAnchorElement | null = null;

    runWithOwner(rootOwner, () => {
      linkRoot = Link({
        to: '/',
        class: 'nav-link',
        activeClass: 'is-active',
        exactActiveClass: 'is-exact',
        children: 'Home',
      });

      linkDashboard = Link({
        to: '/dashboard',
        class: 'nav-link',
        activeClass: 'is-active',
        exactActiveClass: 'is-exact',
        children: 'Dashboard',
      });

      linkSettings = Link({
        to: '/dashboard/settings',
        class: 'nav-link',
        activeClass: 'is-active',
        exactActiveClass: 'is-exact',
        children: 'Settings',
      });
    });

    // Currently at /dashboard
    expect(linkDashboard!.className).toContain('is-active');
    expect(linkDashboard!.className).toContain('is-exact');
    expect(linkDashboard!.getAttribute('aria-current')).toBe('page');

    expect(linkSettings!.className).not.toContain('is-active');
    expect(linkSettings!.getAttribute('aria-current')).toBeNull();

    // Click linkSettings
    linkSettings!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // Wait microtask for router navigation
    await new Promise((r) => setTimeout(r, 10));

    expect(router.currentRoute().location.pathname).toBe('/dashboard/settings');

    // At /dashboard/settings:
    // linkDashboard is active (parent prefix) but not exact
    expect(linkDashboard!.className).toContain('is-active');
    expect(linkDashboard!.className).not.toContain('is-exact');
    expect(linkDashboard!.getAttribute('aria-current')).toBeNull();

    // linkSettings is both active and exact
    expect(linkSettings!.className).toContain('is-active');
    expect(linkSettings!.className).toContain('is-exact');
    expect(linkSettings!.getAttribute('aria-current')).toBe('page');

    router.dispose();
  });

  it('renders index route inside layout without parent shadowing and preserves multi-level nested layouts', async () => {
    let rootMounts = 0;
    let rootCleanups = 0;
    let dashMounts = 0;
    let dashCleanups = 0;

    const RootLayout: SeaComponent = (_props, slots?: SlotsMap) => {
      rootMounts++;
      onCleanup(() => {
        rootCleanups++;
      });
      const div = document.createElement('div');
      div.className = 'root-layout';
      const slotAnchor = document.createComment('root-slot');
      div.appendChild(slotAnchor);
      renderSlot(slotAnchor, slots, 'default');
      return div;
    };

    const DashLayout: SeaComponent = (_props, slots?: SlotsMap) => {
      dashMounts++;
      onCleanup(() => {
        dashCleanups++;
      });
      const div = document.createElement('section');
      div.className = 'dash-layout';
      const slotAnchor = document.createComment('dash-slot');
      div.appendChild(slotAnchor);
      renderSlot(slotAnchor, slots, 'default');
      return div;
    };

    const DashIndex: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'dash-index';
      div.textContent = 'Dashboard Overview';
      return div;
    };

    const DashSettings: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'dash-settings';
      div.textContent = 'Dashboard Settings';
      return div;
    };

    const ProfilePage: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'profile-page';
      div.textContent = 'User Profile';
      return div;
    };

    const router = createRouter({
      initialUrl: '/dashboard',
      routes: [
        {
          layout: RootLayout,
          children: [
            {
              path: '/dashboard',
              layout: DashLayout,
              children: [
                { index: true, component: DashIndex },
                { path: 'settings', component: DashSettings },
              ],
            },
            { path: '/profile', component: ProfilePage },
          ],
        },
      ],
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(rootMounts).toBe(1);
    expect(dashMounts).toBe(1);
    expect(container.querySelector('#dash-index')?.textContent).toBe('Dashboard Overview');

    // Navigate to /dashboard/settings: BOTH RootLayout & DashLayout must be preserved
    await router.navigate('/dashboard/settings');
    expect(rootMounts).toBe(1);
    expect(dashMounts).toBe(1);
    expect(rootCleanups).toBe(0);
    expect(dashCleanups).toBe(0);
    expect(container.querySelector('#dash-index')).toBeNull();
    expect(container.querySelector('#dash-settings')?.textContent).toBe('Dashboard Settings');

    // Navigate to /profile: RootLayout is preserved, DashLayout is cleaned up
    await router.navigate('/profile');
    expect(rootMounts).toBe(1);
    expect(rootCleanups).toBe(0);
    expect(dashCleanups).toBe(1);
    expect(container.querySelector('.dash-layout')).toBeNull();
    expect(container.querySelector('#profile-page')?.textContent).toBe('User Profile');

    router.dispose();
  });

  it('supports pathless layout groups and catch-all declarative routes', async () => {
    const AuthLayout: SeaComponent = (_props, slots?: SlotsMap) => {
      const div = document.createElement('div');
      div.className = 'auth-shell';
      const anchor = document.createComment('auth-slot');
      div.appendChild(anchor);
      renderSlot(anchor, slots, 'default');
      return div;
    };

    const LoginPage: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'login';
      div.textContent = 'Login';
      return div;
    };

    const DocsPage: SeaComponent = () => {
      const div = document.createElement('div');
      div.id = 'docs';
      div.textContent = `Docs: ${useParams('slug')}`;
      return div;
    };

    const router = createRouter({
      initialUrl: '/login',
      routes: [
        {
          layout: AuthLayout,
          children: [{ path: '/login', component: LoginPage }],
        },
        { path: '/docs/*slug', component: DocsPage },
      ],
    });

    await router.isReady();

    const rootOwner = createOwner(null, false);
    const container = document.createElement('div');
    runWithOwner(rootOwner, () => {
      container.appendChild(RouterView({ router }));
    });

    expect(container.querySelector('.auth-shell #login')?.textContent).toBe('Login');

    await router.navigate('/docs/guides/routing/nested');
    expect(container.querySelector('.auth-shell')).toBeNull();
    expect(container.querySelector('#docs')?.textContent).toBe('Docs: guides/routing/nested');

    router.dispose();
  });
});
