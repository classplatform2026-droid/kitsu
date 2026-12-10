import { useMemo, useState } from 'react';
import { Check, CheckSquare, Plus, Trash2 } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';

type TaskFilter = 'all' | 'active' | 'done';

export function TodoListPanel() {
  const { tasks, addTask, toggleTask, deleteTask, clearCompletedTasks, notifyUserInteraction } =
    useKitsu();

  const [titleInput, setTitleInput] = useState('');
  const [priority, setPriority] = useState<'normal' | 'high'>('normal');
  const [filter, setFilter] = useState<TaskFilter>('all');

  const pendingCount = tasks.filter((t) => !t.done).length;
  const doneCount = tasks.filter((t) => t.done).length;

  const filteredTasks = useMemo(() => {
    if (filter === 'active') return tasks.filter((t) => !t.done);
    if (filter === 'done') return tasks.filter((t) => t.done);
    return tasks;
  }, [tasks, filter]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = titleInput.trim();
    if (!cleaned) return;
    notifyUserInteraction();
    addTask(cleaned, priority);
    setTitleInput('');
    setPriority('normal');
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Add Task Card */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              To-Do List
            </h2>
            <p className="text-xs text-[#8F9BAD]">
              Manage your daily tasks here — automatically synced with Dashboard&apos;s Today&apos;s Tasks.
            </p>
          </div>
          <div className="text-xs text-[#8F9BAD] tabular-nums">
            {pendingCount} pending · {doneCount} completed
          </div>
        </div>

        <form onSubmit={handleCreate} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Write a new task or reminder..."
            className="min-w-[220px] flex-1 rounded-lg border border-[#2C3340] bg-[#111318] px-3.5 py-2 text-sm text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
          />

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value === 'high' ? 'high' : 'normal')}
            className="rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
            aria-label="Task priority"
          >
            <option value="normal">Normal</option>
            <option value="high">High Priority</option>
          </select>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Add Task</span>
          </button>
        </form>
      </section>

      {/* Task List Card */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C3340] px-5 py-3">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] p-0.5">
            {(
              [
                { id: 'all', label: `All (${tasks.length})` },
                { id: 'active', label: `Pending (${pendingCount})` },
                { id: 'done', label: `Done (${doneCount})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filter === item.id
                    ? 'bg-[#223552] text-[#E8F0FF]'
                    : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {doneCount > 0 && (
            <button
              type="button"
              onClick={clearCompletedTasks}
              className="text-xs text-[#8F9BAD] hover:text-[#F06D78] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Clear Completed
            </button>
          )}
        </div>

        {filteredTasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <CheckSquare className="h-8 w-8 text-[#5BA2FF]/70" />
            <div className="mt-3 text-sm font-medium text-[#E8F0FF]">
              {filter === 'done'
                ? 'No completed tasks yet'
                : filter === 'active'
                  ? 'All tasks completed!'
                  : 'Your To-Do list is empty'}
            </div>
            <p className="mt-1 text-xs text-[#8F9BAD]">
              Add a task above to keep track of reminders and daily goals with Kitsu.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#2C3340]">
            {filteredTasks.map((task) => (
              <li
                key={task.id}
                className="group flex items-center justify-between gap-3 px-5 py-3 hover:bg-[#252B37]/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => toggleTask(task.id)}
                  className="flex flex-1 items-center gap-3 text-left min-w-0 cursor-pointer"
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                      task.done
                        ? 'border-[#368BFF] bg-[#368BFF] text-[#E8F0FF]'
                        : 'border-[#343B48] bg-[#161A22] group-hover:border-[#5BA2FF]'
                    }`}
                  >
                    {task.done && <Check className="h-3.5 w-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span
                      className={`block text-sm truncate ${
                        task.done ? 'text-[#8F9BAD] line-through' : 'text-[#E8F0FF]'
                      }`}
                    >
                      {task.title}
                    </span>
                    {task.priority === 'high' && !task.done && (
                      <span className="text-[11px] font-medium text-[#F5B74F]">
                        High priority
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => deleteTask(task.id)}
                  className="rounded-lg p-1.5 text-[#8F9BAD] hover:text-[#F06D78] transition-colors cursor-pointer shrink-0"
                  aria-label={`Delete task ${task.title}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
