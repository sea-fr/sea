// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { Check, Search } from 'lucide-react';
import { flushSync, signal } from '@sea/reactivity';
import { defineIcon, Icon, renderIconSvg, ssrIcon, type IconNode } from '@sea/icons';
import {
  adaptLucide,
  createLucideIcon,
  createLucideIcons,
  extractLucideNode,
} from '@sea/icons/lucide';

const SAMPLE_ARROW: IconNode = [
  ['path', { d: 'M5 12h14' }],
  ['path', { d: 'm12 5 7 7-7 7' }],
];

describe('@sea/icons & @sea/icons/lucide', () => {
  it('renders SVG elements reactively with decorative defaults and accessible labeling', () => {
    const size = signal(18);
    const active = signal(false);

    const decorative = Icon({
      nodes: SAMPLE_ARROW,
      size: () => size.get(),
      'aria-expanded': () => active.get(),
    });

    expect(decorative.tagName.toLowerCase()).toBe('svg');
    expect(decorative.getAttribute('width')).toBe('18');
    expect(decorative.getAttribute('height')).toBe('18');
    expect(decorative.getAttribute('aria-hidden')).toBe('true');
    expect(decorative.getAttribute('aria-expanded')).toBe('false');
    expect(decorative.querySelectorAll('path').length).toBe(2);

    flushSync(() => {
      size.set(32);
      active.set(true);
    });
    expect(decorative.getAttribute('width')).toBe('32');
    expect(decorative.getAttribute('height')).toBe('32');
    expect(decorative.getAttribute('aria-expanded')).toBe('true');

    const labeled = Icon({
      nodes: SAMPLE_ARROW,
      title: 'Next step',
      absoluteStrokeWidth: true,
      size: 48,
      strokeWidth: 2,
    });
    expect(labeled.getAttribute('role')).toBe('img');
    expect(labeled.getAttribute('aria-hidden')).toBeNull();
    expect(labeled.querySelector('title')?.textContent).toBe('Next step');
    expect(labeled.getAttribute('stroke-width')).toBe('1');
  });

  it('defines reusable icon components with Sea getter props and click listeners', () => {
    const ArrowRight = defineIcon('ArrowRight', SAMPLE_ARROW);
    const clicks = vi.fn();
    const color = signal('#0f172a');

    const props = {
      get color() {
        return color.get();
      },
      size: 20,
      ariaLabel: 'Go right',
      onClick: clicks,
    };

    const el = ArrowRight(props);
    expect(ArrowRight.iconName).toBe('ArrowRight');
    expect(el.getAttribute('stroke')).toBe('#0f172a');
    expect(el.getAttribute('aria-label')).toBe('Go right');
    expect(el.getAttribute('role')).toBe('img');
    expect(el.getAttribute('aria-hidden')).toBeNull();

    flushSync(() => {
      color.set('#38bdf8');
    });
    expect(el.getAttribute('stroke')).toBe('#38bdf8');

    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toHaveBeenCalledTimes(1);
  });

  it('serializes safe SSR SVG markup with explicit boolean aria-* values', () => {
    const html = ssrIcon(SAMPLE_ARROW, {
      size: 16,
      title: 'Refresh <now> & verify',
      'aria-pressed': false,
      'aria-hidden': false,
    });
    expect(html).toContain('width="16"');
    expect(html).toContain('height="16"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-hidden="false"');
    expect(html).toContain('<title>Refresh &lt;now&gt; &amp; verify</title>');
    expect(html).toContain('<path d="M5 12h14" />');
    expect(renderIconSvg(SAMPLE_ARROW, {})).toContain('aria-hidden="true"');
  });

  it('adapts lucide IconNode tuples and real lucide-react exports seamlessly', () => {
    const RawArrow = createLucideIcon('RawArrow', SAMPLE_ARROW);
    expect(RawArrow({ size: 14 }).querySelectorAll('path').length).toBe(2);

    const extracted = extractLucideNode(Check);
    expect(extracted.iconNode.length).toBeGreaterThan(0);

    const CheckIcon = adaptLucide(Check, 'Check');
    const svgCheck = CheckIcon({ size: 22, class: 'text-emerald-500' });
    expect(svgCheck.getAttribute('width')).toBe('22');
    expect(svgCheck.getAttribute('class')).toBe('text-emerald-500');
    expect(svgCheck.querySelectorAll('path').length).toBeGreaterThan(0);

    const { Check: BatchCheck, Search: BatchSearch } = createLucideIcons({ Check, Search });
    expect(BatchCheck.iconName).toBe('Check');
    expect(BatchSearch.iconName).toBe('Search');
    expect(BatchSearch().querySelectorAll('circle, path').length).toBeGreaterThanOrEqual(2);

    expect(() => extractLucideNode({} as never)).toThrow(/@sea\/icons\/lucide/);
  });
});
