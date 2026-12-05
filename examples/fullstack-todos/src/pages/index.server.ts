export interface TodoItem {
  id: string;
  title: string;
  done: boolean;
}

const todos: TodoItem[] = [
  { id: '1', title: 'Compile .sea components without Virtual DOM', done: true },
  { id: '2', title: 'Ship fullstack SSR actions with @sea-fr/kit', done: false },
];

export async function load({ depends }: { depends: (tag: string) => void }) {
  depends('todos:list');
  return {
    items: [...todos],
    isr: { revalidate: 60, tags: ['todos:list'] },
  };
}

export const actions = {
  add: async ({ request, invalidate }: { request: Request; invalidate: (tag: string) => void }) => {
    const form = await request.formData();
    const title = String(form.get('title') ?? '').trim();
    if (!title) {
      return { ok: false, error: 'Todo title is required.' };
    }
    todos.push({
      id: String(Date.now()),
      title,
      done: false,
    });
    invalidate('todos:list');
    return { ok: true };
  },
};
