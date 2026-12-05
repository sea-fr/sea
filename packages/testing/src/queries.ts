export type TextMatch = string | RegExp;

export interface MatcherOptions {
  readonly exact?: boolean;
}

export interface RoleQueryOptions extends MatcherOptions {
  readonly name?: TextMatch;
}

export interface WaitForOptions {
  readonly timeout?: number;
  readonly interval?: number;
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function cssEscape(value: string): string {
  return value.replace(/([^\w-])/g, '\\$1');
}

function matchesText(
  actual: string | null | undefined,
  expected: TextMatch,
  exact = false
): boolean {
  const clean = normalizeText(actual ?? '');
  if (expected instanceof RegExp) {
    expected.lastIndex = 0;
    return expected.test(clean);
  }
  const needle = normalizeText(expected);
  return exact ? clean === needle : clean.includes(needle);
}

const IMPLICIT_ROLES: Record<string, string | ((el: Element) => string | null)> = {
  a: (el) => (el.hasAttribute('href') ? 'link' : null),
  article: 'article',
  aside: 'complementary',
  button: 'button',
  dialog: 'dialog',
  footer: 'contentinfo',
  form: 'form',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  header: 'banner',
  img: 'img',
  input: (el) => {
    const t = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (t === 'button' || t === 'submit' || t === 'reset') return 'button';
    if (t === 'checkbox') return 'checkbox';
    if (t === 'radio') return 'radio';
    if (t === 'search') return 'searchbox';
    if (t === 'range') return 'slider';
    if (t === 'number') return 'spinbutton';
    return 'textbox';
  },
  li: 'listitem',
  main: 'main',
  nav: 'navigation',
  ol: 'list',
  option: 'option',
  progress: 'progressbar',
  section: (el) =>
    el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') ? 'region' : null,
  select: 'combobox',
  table: 'table',
  textarea: 'textbox',
  ul: 'list',
};

function getElementRole(el: Element): string | null {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit.trim().toLowerCase();
  const tag = el.tagName.toLowerCase();
  const resolver = IMPLICIT_ROLES[tag];
  if (!resolver) return null;
  return typeof resolver === 'function' ? resolver(el) : resolver;
}

function getAccessibleName(el: Element, root: ParentNode): string {
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return ariaLabel;

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => root.querySelector(`#${cssEscape(id)}`)?.textContent ?? '')
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
  }

  const tag = el.tagName.toLowerCase();
  if (tag === 'img') {
    return el.getAttribute('alt') ?? '';
  }
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const id = el.getAttribute('id');
    if (id) {
      const label = root.querySelector(`label[for="${cssEscape(id)}"]`);
      if (label?.textContent) return label.textContent;
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent;
    if (tag === 'input') {
      return el.getAttribute('value') ?? el.getAttribute('placeholder') ?? '';
    }
  }

  return el.getAttribute('title') ?? el.textContent ?? '';
}

function listElements(container: ParentNode): Element[] {
  return Array.from(container.querySelectorAll('*'));
}

async function pollQuery<T>(
  getter: () => T,
  options: WaitForOptions = {}
): Promise<T> {
  const timeout = options.timeout ?? 1000;
  const interval = options.interval ?? 16;
  const deadline = Date.now() + timeout;
  let lastError: unknown;

  while (true) {
    try {
      return getter();
    } catch (err) {
      lastError = err;
      if (Date.now() >= deadline) {
        throw lastError;
      }
      await new Promise((r) => setTimeout(r, interval));
    }
  }
}

export interface BoundQueries {
  queryAllByText(match: TextMatch, opts?: MatcherOptions): Element[];
  getAllByText(match: TextMatch, opts?: MatcherOptions): Element[];
  queryByText(match: TextMatch, opts?: MatcherOptions): Element | null;
  getByText(match: TextMatch, opts?: MatcherOptions): Element;
  findByText(match: TextMatch, opts?: MatcherOptions & WaitForOptions): Promise<Element>;

  queryAllByTestId(testId: string): Element[];
  getAllByTestId(testId: string): Element[];
  queryByTestId(testId: string): Element | null;
  getByTestId(testId: string): Element;
  findByTestId(testId: string, opts?: WaitForOptions): Promise<Element>;

  queryAllByRole(role: string, opts?: RoleQueryOptions): Element[];
  getAllByRole(role: string, opts?: RoleQueryOptions): Element[];
  queryByRole(role: string, opts?: RoleQueryOptions): Element | null;
  getByRole(role: string, opts?: RoleQueryOptions): Element;
  findByRole(role: string, opts?: RoleQueryOptions & WaitForOptions): Promise<Element>;

  queryByLabelText(match: TextMatch, opts?: MatcherOptions): Element | null;
  getByLabelText(match: TextMatch, opts?: MatcherOptions): Element;
  findByLabelText(match: TextMatch, opts?: MatcherOptions & WaitForOptions): Promise<Element>;

  queryByPlaceholderText(match: TextMatch, opts?: MatcherOptions): Element | null;
  getByPlaceholderText(match: TextMatch, opts?: MatcherOptions): Element;
  findByPlaceholderText(
    match: TextMatch,
    opts?: MatcherOptions & WaitForOptions
  ): Promise<Element>;
}

export function createQueries(container: ParentNode): BoundQueries {
  const assertSingle = (items: Element[], desc: string): Element => {
    if (items.length === 0) {
      const preview =
        'innerHTML' in container ? (container as Element).innerHTML.slice(0, 300) : '';
      throw new Error(`Unable to find an element matching ${desc}.\nDOM:\n${preview}`);
    }
    if (items.length > 1) {
      throw new Error(`Found multiple elements (${items.length}) matching ${desc}.`);
    }
    return items[0]!;
  };

  const assertAtLeastOne = (items: Element[], desc: string): Element[] => {
    if (items.length === 0) {
      throw new Error(`Unable to find any elements matching ${desc}.`);
    }
    return items;
  };

  const queryAllByText = (match: TextMatch, opts?: MatcherOptions): Element[] => {
    const exact = opts?.exact ?? false;
    const all = listElements(container).filter((el) => {
      if (el.tagName.toLowerCase() === 'script' || el.tagName.toLowerCase() === 'style') {
        return false;
      }
      if (!matchesText(el.textContent, match, exact)) return false;
      // Prefer innermost matching element unless children don't match
      const hasMatchingChild = Array.from(el.children).some((c) =>
        matchesText(c.textContent, match, exact)
      );
      return !hasMatchingChild;
    });
    return all;
  };

  const queryByText = (match: TextMatch, opts?: MatcherOptions): Element | null => {
    const found = queryAllByText(match, opts);
    if (found.length > 1) {
      throw new Error(`Found multiple elements matching text "${String(match)}".`);
    }
    return found[0] ?? null;
  };

  const getAllByText = (match: TextMatch, opts?: MatcherOptions): Element[] =>
    assertAtLeastOne(queryAllByText(match, opts), `text "${String(match)}"`);

  const getByText = (match: TextMatch, opts?: MatcherOptions): Element =>
    assertSingle(queryAllByText(match, opts), `text "${String(match)}"`);

  const findByText = (
    match: TextMatch,
    opts?: MatcherOptions & WaitForOptions
  ): Promise<Element> => pollQuery(() => getByText(match, opts), opts);

  const queryAllByTestId = (testId: string): Element[] =>
    Array.from(container.querySelectorAll(`[data-testid="${cssEscape(testId)}"]`));

  const getAllByTestId = (testId: string): Element[] =>
    assertAtLeastOne(queryAllByTestId(testId), `data-testid="${testId}"`);

  const queryByTestId = (testId: string): Element | null => {
    const found = queryAllByTestId(testId);
    if (found.length > 1) {
      throw new Error(`Found multiple elements with data-testid="${testId}".`);
    }
    return found[0] ?? null;
  };

  const getByTestId = (testId: string): Element =>
    assertSingle(queryAllByTestId(testId), `data-testid="${testId}"`);

  const findByTestId = (testId: string, opts?: WaitForOptions): Promise<Element> =>
    pollQuery(() => getByTestId(testId), opts);

  const queryAllByRole = (role: string, opts?: RoleQueryOptions): Element[] => {
    const targetRole = role.toLowerCase();
    return listElements(container).filter((el) => {
      if (getElementRole(el) !== targetRole) return false;
      if (opts?.name !== undefined) {
        return matchesText(getAccessibleName(el, container), opts.name, opts.exact ?? false);
      }
      return true;
    });
  };

  const getAllByRole = (role: string, opts?: RoleQueryOptions): Element[] =>
    assertAtLeastOne(queryAllByRole(role, opts), `role="${role}"`);

  const queryByRole = (role: string, opts?: RoleQueryOptions): Element | null => {
    const found = queryAllByRole(role, opts);
    if (found.length > 1) {
      throw new Error(`Found multiple elements with role="${role}".`);
    }
    return found[0] ?? null;
  };

  const getByRole = (role: string, opts?: RoleQueryOptions): Element =>
    assertSingle(
      queryAllByRole(role, opts),
      opts?.name ? `role="${role}" name="${String(opts.name)}"` : `role="${role}"`
    );

  const findByRole = (
    role: string,
    opts?: RoleQueryOptions & WaitForOptions
  ): Promise<Element> => pollQuery(() => getByRole(role, opts), opts);

  const queryByLabelText = (match: TextMatch, opts?: MatcherOptions): Element | null => {
    const exact = opts?.exact ?? false;
    const labels = Array.from(container.querySelectorAll('label'));
    const results: Element[] = [];

    for (const label of labels) {
      if (!matchesText(label.textContent, match, exact)) continue;
      const htmlFor = label.getAttribute('for');
      if (htmlFor) {
        const target = container.querySelector(`#${cssEscape(htmlFor)}`);
        if (target) results.push(target);
      } else {
        const control = label.querySelector('input, textarea, select, button');
        if (control) results.push(control);
      }
    }

    for (const el of Array.from(container.querySelectorAll('[aria-label]'))) {
      if (matchesText(el.getAttribute('aria-label'), match, exact)) {
        results.push(el);
      }
    }

    const unique = Array.from(new Set(results));
    if (unique.length > 1) {
      throw new Error(`Found multiple controls matching label "${String(match)}".`);
    }
    return unique[0] ?? null;
  };

  const getByLabelText = (match: TextMatch, opts?: MatcherOptions): Element => {
    const found = queryByLabelText(match, opts);
    if (!found) {
      throw new Error(`Unable to find a control with label "${String(match)}".`);
    }
    return found;
  };

  const findByLabelText = (
    match: TextMatch,
    opts?: MatcherOptions & WaitForOptions
  ): Promise<Element> => pollQuery(() => getByLabelText(match, opts), opts);

  const queryByPlaceholderText = (
    match: TextMatch,
    opts?: MatcherOptions
  ): Element | null => {
    const exact = opts?.exact ?? false;
    const matches = Array.from(container.querySelectorAll('[placeholder]')).filter((el) =>
      matchesText(el.getAttribute('placeholder'), match, exact)
    );
    if (matches.length > 1) {
      throw new Error(`Found multiple elements matching placeholder "${String(match)}".`);
    }
    return matches[0] ?? null;
  };

  const getByPlaceholderText = (match: TextMatch, opts?: MatcherOptions): Element => {
    const found = queryByPlaceholderText(match, opts);
    if (!found) {
      throw new Error(`Unable to find an element with placeholder "${String(match)}".`);
    }
    return found;
  };

  const findByPlaceholderText = (
    match: TextMatch,
    opts?: MatcherOptions & WaitForOptions
  ): Promise<Element> => pollQuery(() => getByPlaceholderText(match, opts), opts);

  return {
    queryAllByText,
    getAllByText,
    queryByText,
    getByText,
    findByText,
    queryAllByTestId,
    getAllByTestId,
    queryByTestId,
    getByTestId,
    findByTestId,
    queryAllByRole,
    getAllByRole,
    queryByRole,
    getByRole,
    findByRole,
    queryByLabelText,
    getByLabelText,
    findByLabelText,
    queryByPlaceholderText,
    getByPlaceholderText,
    findByPlaceholderText,
  };
}
