import { describe, expect, it } from 'vitest';
import { compile } from '@sea/compiler';
import { compileDom } from '@sea/compiler/dom';

describe('Compile-time HTML5 parser invariant detection', () => {
  it('warns on non-void self-closing HTML elements (SEA214) while allowing void, SVG, and component tags', () => {
    const bad = compile(
      `
      <template>
        <div class="empty" />
        <span />
        <p />
        <textarea />
        <custom-widget />
        <svg viewBox="0 0 10 10"><foreignObject><div /></foreignObject></svg>
      </template>
      `,
      { filename: 'SelfClosingBad.sea', sourceMaps: false }
    );

    const sea214 = bad.diagnostics.filter((d) => d.code === 'SEA214');
    expect(sea214).toHaveLength(6);
    expect(sea214.every((d) => d.severity === 'warning' && Boolean(d.hint) && Boolean(d.span))).toBe(
      true
    );
    expect(bad.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);

    const good = compile(
      `
      <script>
        import MyWidget from './MyWidget.sea';
      </script>
      <template>
        <input type="text" />
        <br />
        <hr />
        <img src="/logo.png" alt="Logo" />
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /></svg>
        <svg viewBox="0 0 24 24" />
        <MyWidget />
        <slot name="icon" />
        <portal target="body" />
        <boundary />
        <component is={MyWidget} />
      </template>
      `,
      { filename: 'SelfClosingGood.sea', sourceMaps: false }
    );
    expect(good.diagnostics).toEqual([]);
  });

  it('warns on <table> without <tbody>/<thead>/<tfoot> and missing <tr>/<colgroup> wrappers (SEA215)', () => {
    const missingTbody = compile(
      `
      <script>
        let rows = state([{ id: 1, label: 'Alpha' }]);
      </script>
      <template>
        <table>
          <tr><td>Direct row</td></tr>
          {#each rows as row (row.id)}
            <tr><td>{row.label}</td></tr>
          {/each}
        </table>
      </template>
      `,
      { filename: 'TableNoTbody.sea', sourceMaps: false }
    );

    const sea215 = missingTbody.diagnostics.filter((d) => d.code === 'SEA215');
    expect(sea215).toHaveLength(2);
    expect(sea215.every((d) => d.severity === 'warning' && d.message.includes('<tbody>'))).toBe(true);

    const missingTrAndColgroup = compile(
      `
      <template>
        <table>
          <col span="2" />
          <tbody>
            <td>Orphan cell</td>
          </tbody>
        </table>
      </template>
      `,
      { filename: 'TableMissingWrappers.sea', sourceMaps: false }
    );
    const wrapperWarnings = missingTrAndColgroup.diagnostics.filter((d) => d.code === 'SEA215');
    expect(wrapperWarnings).toHaveLength(2);

    const validTable = compile(
      `
      <script>
        let rows = state([{ id: 1, name: 'Ada' }]);
      </script>
      <template>
        <table>
          <caption><div>Users</div></caption>
          <colgroup><col span="1" /></colgroup>
          <thead>
            <tr><th>Name</th></tr>
          </thead>
          <tbody>
            {#each rows as row (row.id)}
              <tr>
                <td><p>{row.name}</p></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </template>
      `,
      { filename: 'ValidTable.sea', sourceMaps: false }
    );
    expect(validTable.diagnostics).toEqual([]);
  });

  it('warns on foster-parented elements or text directly inside table structural tags (SEA217)', () => {
    const foster = compile(
      `
      <template>
        <table>
          Stray table text
          <div class="bad">Fostered</div>
          <tbody>
            <span>Also fostered</span>
            <tr>
              <p>Bad cell child</p>
              <td><div>Valid inside td</div></td>
            </tr>
          </tbody>
        </table>
      </template>
      `,
      { filename: 'FosterParentTable.sea', sourceMaps: false }
    );

    const sea217 = foster.diagnostics.filter((d) => d.code === 'SEA217');
    expect(sea217).toHaveLength(4);
    expect(sea217.every((d) => d.severity === 'warning' && d.message.includes('foster-parent'))).toBe(
      true
    );
  });

  it('warns on block/p-closing elements inside <p> (SEA216) including across inline elements and control flow', () => {
    const badP = compile(
      `
      <script>
        let show = state(true);
      </script>
      <template>
        <p><div>Direct block</div></p>
        <p><span><ul><li>Through inline</li></ul></span></p>
        <p>{#if show}<section>Conditional block</section>{/if}</p>
        <p><p>Nested p</p></p>
        <p><hr /></p>
      </template>
      `,
      { filename: 'BlockInP.sea', sourceMaps: false }
    );

    const sea216 = badP.diagnostics.filter((d) => d.code === 'SEA216');
    expect(sea216).toHaveLength(5);
    expect(sea216.every((d) => d.severity === 'warning' && d.message.includes('implicitly close <p>'))).toBe(
      true
    );

    const validP = compile(
      `
      <template>
        <p>
          <span><strong>Inline phrasing</strong> and <a href="/docs">links</a></span>
          <button type="button"><div>Button scope boundary</div></button>
        </p>
      </template>
      `,
      { filename: 'ValidP.sea', sourceMaps: false }
    );
    expect(validP.diagnostics).toEqual([]);
  });

  it('warns on nested <a>, <button>, and <form> tags (SEA218) and surfaces warnings in compileDom and SSR', () => {
    const source = `
      <template>
        <a href="/outer"><a href="/inner">Nested Link</a></a>
        <button><button>Nested Button</button></button>
        <form><form><input type="text" /></form></form>
      </template>
    `;

    const domSubpathRes = compileDom(source, { filename: 'NestedInteractive.sea', sourceMaps: false });
    const ssrRes = compile(source, { filename: 'NestedInteractive.sea', target: 'ssr', sourceMaps: false });

    for (const res of [domSubpathRes, ssrRes]) {
      const sea218 = res.diagnostics.filter((d) => d.code === 'SEA218');
      expect(sea218).toHaveLength(3);
      expect(sea218.every((d) => d.severity === 'warning')).toBe(true);
      expect(res.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    }
  });
});
