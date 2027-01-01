import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import { useData } from '../../app/DataProvider';
import { useToast } from '../../app/Toasts';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { addCategory, deleteCategory, renameCategory, reorderCategories } from '../../db/repo';
import type { Category } from '../../db/types';
import { Section } from './SettingsPage';

export function CategoriesSection() {
  const data = useData();
  const toast = useToast();
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [target, setTarget] = useState('');
  const [order, setOrder] = useState<string[] | null>(null); // unsaved order; null means show the server's
  const [dragging, setDragging] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  const saveQueue = useRef(Promise.resolve());
  const pendingSaves = useRef(0);

  // Fresh server data replaces the local order, unless a newer move is still in progress.
  useEffect(() => {
    if (!dragging && pendingSaves.current === 0) setOrder(null);
  }, [data.categories]);

  // A category missing from the local order was just added, so it goes last.
  const position = (c: Category) => (order!.includes(c.id) ? order!.indexOf(c.id) : order!.length);
  const categories = order ? [...data.categories].sort((a, b) => position(a) - position(b)) : data.categories;

  const move = (id: string, to: number) => {
    const ids = categories.map((c) => c.id).filter((x) => x !== id);
    ids.splice(to, 0, id);
    setOrder(ids);
    return ids;
  };

  // Saves run one at a time so quick successive moves reach the server in order.
  const save = (id: string, ids: string[]) => {
    setAnnouncement(`${data.categories.find((c) => c.id === id)?.name} moved to position ${ids.indexOf(id) + 1} of ${ids.length}.`);
    pendingSaves.current++;
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        await reorderCategories(ids);
      } catch {
        setOrder(null);
        toast.show('Could not save the new order.', { tone: 'error' });
      } finally {
        pendingSaves.current--;
      }
    });
  };

  const dragTo = (id: string, clientY: number) => {
    const rows = [...listRef.current!.children].filter((_, i) => categories[i]?.id !== id);
    return move(id, rows.filter((row) => {
      const box = row.getBoundingClientRect();
      return box.top + box.height / 2 < clientY;
    }).length);
  };

  const onDrop = (e: PointerEvent) => {
    if (!dragging) return;
    const ids = dragTo(dragging, e.clientY);
    setDragging(null);
    if (ids.some((id, i) => id !== data.categories[i]?.id)) save(dragging, ids);
  };

  const usage = (id: string) => data.expenses.filter((e) => e.categoryId === id).length + data.templates.filter((t) => t.categoryId === id).length;
  const others = removing ? data.categories.filter((c) => c.id !== removing.id) : [];

  return (
    <Section id="categories" title="Categories" intro="Drag to reorder. Rename freely — past transactions follow. Deleting a category moves its transactions to another one.">
      <ul
        ref={listRef}
        className="rows"
        onPointerMove={(e) => dragging && dragTo(dragging, e.clientY)}
        onPointerUp={onDrop}
        onPointerCancel={() => {
          setDragging(null);
          setOrder(null);
        }}
      >
        {categories.map((c, i) => (
          <li key={c.id} className={`rows__item${dragging === c.id ? ' rows__item--dragging' : ''}`}>
            {editing?.id === c.id ? (
              <form
                className="inline-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await renameCategory(c.id, editing.name);
                  if (!ok) toast.show('That name is empty or already used.', { tone: 'error' });
                  else setEditing(null);
                }}
              >
                <label className="sr-only" htmlFor={`cat-${c.id}`}>Category name</label>
                <input id={`cat-${c.id}`} className="input" value={editing.name} maxLength={40} autoFocus onChange={(e) => setEditing({ id: c.id, name: e.target.value })} />
                <button className="btn btn--sm btn--primary" type="submit">Save</button>
                <button className="btn btn--sm" type="button" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <span className="row rows__label">
                  <button
                    type="button"
                    className="drag-handle"
                    aria-label={`Reorder ${c.name}`}
                    aria-describedby="cat-reorder-help"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      // Captured on the list: reordering moves this button in the DOM, which would drop its own capture.
                      listRef.current!.setPointerCapture(e.pointerId);
                      setDragging(c.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      const to = e.key === 'ArrowUp' ? i - 1 : i + 1;
                      if (to >= 0 && to < categories.length) save(c.id, move(c.id, to));
                    }}
                  >
                    <GripVertical size={18} aria-hidden="true" />
                  </button>
                  <span><strong>{c.name}</strong> <span className="dim">· {usage(c.id)} in use</span></span>
                </span>
                <span className="row">
                  <button type="button" className="link-btn" onClick={() => setEditing({ id: c.id, name: c.name })} aria-label={`Rename ${c.name}`}>Rename</button>
                  {data.categories.length > 1 && (
                    <button
                      type="button"
                      className="link-btn link-btn--danger"
                      aria-label={`Delete ${c.name}`}
                      onClick={() => {
                        setRemoving(c);
                        setTarget(data.categories.find((x) => x.id !== c.id && x.id === 'cat-other')?.id ?? data.categories.find((x) => x.id !== c.id)!.id);
                      }}
                    >
                      Delete
                    </button>
                  )}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <p id="cat-reorder-help" className="sr-only">Press the up or down arrow key to move this category.</p>
      <p className="sr-only" role="status">{announcement}</p>
      <form
        className="inline-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const c = await addCategory(newName);
          if (!c) toast.show('Enter a new, unique category name.', { tone: 'error' });
          else setNewName('');
        }}
      >
        <label className="sr-only" htmlFor="cat-new">New category name</label>
        <input id="cat-new" className="input" value={newName} placeholder="New category" maxLength={40} onChange={(e) => setNewName(e.target.value)} />
        <button className="btn" type="submit">Add category</button>
      </form>

      <ConfirmDialog
        open={removing !== null}
        title={`Delete “${removing?.name ?? ''}”?`}
        confirmLabel="Delete category"
        danger
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await deleteCategory(removing.id, target);
          toast.show(`Deleted ${removing.name}.`);
          setRemoving(null);
        }}
      >
        <div className="stack">
          <p>{usage(removing?.id ?? '')} transactions and shortcuts use this category. Move them to:</p>
          <label className="sr-only" htmlFor="cat-target">Move to category</label>
          <select id="cat-target" className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            {others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </ConfirmDialog>
    </Section>
  );
}
