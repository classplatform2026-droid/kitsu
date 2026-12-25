import { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  CheckSquare,
  FileText,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';

type TaskFilter = 'all' | 'active' | 'done';

function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalDateTimeInput(localVal: string): string | null {
  if (!localVal.trim()) return null;
  const d = new Date(localVal);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function formatDueText(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function TodoListPanel() {
  const {
    tasks,
    addTask,
    updateTaskDetails,
    toggleTask,
    deleteTask,
    clearCompletedTasks,
    runTaskWithAi,
    runningTaskAiId,
    notifyUserInteraction,
  } = useKitsu();

  const [titleInput, setTitleInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [dueInput, setDueInput] = useState('');
  const [priority, setPriority] = useState<'normal' | 'high'>('normal');
  const [filter, setFilter] = useState<TaskFilter>('all');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editDue, setEditDue] = useState('');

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
    addTask(cleaned, priority, {
      note: noteInput.trim(),
      due_at: fromLocalDateTimeInput(dueInput),
    });
    setTitleInput('');
    setNoteInput('');
    setDueInput('');
    setPriority('normal');
  };

  const handleSaveEdit = async (id: string) => {
    const cleaned = editTitle.trim();
    if (!cleaned) return;
    await updateTaskDetails(id, {
      title: cleaned,
      note: editNote.trim(),
      due_at: fromLocalDateTimeInput(editDue),
    });
    setEditingId(null);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Add Task Card */}
      <section className="rounded-xl border border-[#2C3340] bg-[#1D222B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#E8F0FF]">
              To-Do List &amp; Scheduled AI Tasks
            </h2>
            <p className="text-xs text-[#8F9BAD]">
              Attach a note and schedule date/time so Kitsu AI can carry it out automatically — synced with Dashboard Quick Actions.
            </p>
          </div>
          <div className="text-xs text-[#8F9BAD] tabular-nums">
            {pendingCount} pending · {doneCount} completed
          </div>
        </div>

        <form onSubmit={handleCreate} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              placeholder="Write a new task or reminder..."
              className="w-full sm:w-auto sm:min-w-[220px] sm:flex-1 rounded-lg border border-[#2C3340] bg-[#111318] px-3.5 py-2 text-sm text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
            />

            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value === 'high' ? 'high' : 'normal')}
              className="min-h-[40px] sm:min-h-0 rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
              aria-label="Task priority"
            >
              <option value="normal">Normal</option>
              <option value="high">High Priority</option>
            </select>

            <button
              type="submit"
              className="inline-flex min-h-[40px] sm:min-h-0 items-center gap-1.5 rounded-lg bg-[#368BFF] px-4 py-2 text-xs font-semibold text-[#E8F0FF] hover:bg-[#5BA2FF] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Add Task</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <textarea
              rows={2}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Optional note or AI instruction (e.g. 'Prepare daily summary' or 'Mute volume')..."
              className="w-full resize-none rounded-lg border border-[#2C3340] bg-[#111318] px-3 py-2 text-xs text-[#E8F0FF] placeholder:text-[#8F9BAD]/60 focus:border-[#368BFF] focus:outline-none"
            />
            <div className="flex flex-col justify-between gap-2 rounded-lg border border-[#2C3340] bg-[#161A22] px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-[#929DAD] flex items-center gap-1.5">
                  <CalendarClock className="h-3.5 w-3.5 text-[#5BA2FF]" />
                  <span>Schedule Time &amp; Date (AI auto-runs)</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setDueInput(
                        toLocalDateTimeInput(new Date(Date.now() + 10 * 60 * 1000).toISOString())
                      )
                    }
                    className="rounded border border-[#2C3340] bg-[#1D222B] px-1.5 py-0.5 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                  >
                    +10m
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDueInput(
                        toLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000).toISOString())
                      )
                    }
                    className="rounded border border-[#2C3340] bg-[#1D222B] px-1.5 py-0.5 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                  >
                    +1h
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
                      setDueInput(toLocalDateTimeInput(d.toISOString()));
                    }}
                    className="rounded border border-[#2C3340] bg-[#1D222B] px-1.5 py-0.5 text-[10px] text-[#929DAD] hover:text-[#E8F0FF] cursor-pointer"
                  >
                    Tom 9a
                  </button>
                </div>
              </div>
              <input
                type="datetime-local"
                value={dueInput}
                onChange={(e) => setDueInput(e.target.value)}
                className="w-full rounded-md border border-[#2C3340] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none [color-scheme:dark]"
              />
            </div>
          </div>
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
              Add a task with an optional note &amp; scheduled time so Kitsu can act on it later.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#2C3340]">
            {filteredTasks.map((task) => {
              const dueText = formatDueText(task.due_at);
              const isRunning = runningTaskAiId === task.id || task.ai_action_status === 'running';
              const isEditing = editingId === task.id;
              return (
                <li
                  key={task.id}
                  className="group px-5 py-3 hover:bg-[#252B37]/40 transition-colors space-y-2"
                >
                  {isEditing ? (
                    <div className="space-y-2 rounded-lg border border-[#368BFF]/50 bg-[#161A22] p-3">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full rounded-md border border-[#2C3340] bg-[#111318] px-3 py-1.5 text-sm text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <textarea
                          rows={2}
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder="Optional note or AI instruction..."
                          className="w-full resize-none rounded-md border border-[#2C3340] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none"
                        />
                        <input
                          type="datetime-local"
                          value={editDue}
                          onChange={(e) => setEditDue(e.target.value)}
                          className="w-full rounded-md border border-[#2C3340] bg-[#111318] px-2.5 py-1.5 text-xs text-[#E8F0FF] focus:border-[#368BFF] focus:outline-none [color-scheme:dark]"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-md px-3 py-1 text-xs text-[#8F9BAD] hover:text-[#E8F0FF] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveEdit(task.id)}
                          className="rounded-md bg-[#368BFF] px-3 py-1 text-xs font-medium text-[#E8F0FF] hover:bg-[#5BA2FF] cursor-pointer"
                        >
                          Save Changes
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => toggleTask(task.id)}
                          className="flex flex-1 items-start gap-3 text-left min-w-0 cursor-pointer"
                        >
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                              task.done
                                ? 'border-[#368BFF] bg-[#368BFF] text-[#E8F0FF]'
                                : 'border-[#343B48] bg-[#161A22] group-hover:border-[#5BA2FF]'
                            }`}
                          >
                            {task.done && <Check className="h-3.5 w-3.5" />}
                          </span>
                          <div className="min-w-0 flex-1 space-y-1">
                            <span
                              className={`block text-sm truncate ${
                                task.done ? 'text-[#8F9BAD] line-through' : 'text-[#E8F0FF]'
                              }`}
                            >
                              {task.title}
                            </span>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                              {task.priority === 'high' && !task.done && (
                                <span className="font-medium text-[#F5B74F]">
                                  High priority
                                </span>
                              )}
                              {dueText && (
                                <span className="inline-flex items-center gap-1 text-[#5BA2FF] tabular-nums">
                                  <CalendarClock className="h-3 w-3" />
                                  <span>{dueText}</span>
                                </span>
                              )}
                              {task.note && (
                                <span className="inline-flex items-center gap-1 text-[#929DAD]">
                                  <FileText className="h-3 w-3 shrink-0" />
                                  <span>{task.note}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isRunning}
                            onClick={() => void runTaskWithAi(task.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] px-2.5 py-1 text-[11px] font-medium text-[#5BA2FF] hover:border-[#368BFF] disabled:opacity-50 cursor-pointer"
                            title="Ask Kitsu AI to carry out this task/note now"
                          >
                            <Sparkles className={`h-3 w-3 ${isRunning ? 'animate-pulse' : ''}`} />
                            <span>{isRunning ? 'Running...' : 'Run AI'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(task.id);
                              setEditTitle(task.title);
                              setEditNote(task.note || '');
                              setEditDue(toLocalDateTimeInput(task.due_at));
                            }}
                            className="rounded-lg p-1.5 text-[#8F9BAD] hover:text-[#E8F0FF] transition-colors cursor-pointer"
                            aria-label={`Edit task ${task.title}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteTask(task.id)}
                            className="rounded-lg p-1.5 text-[#8F9BAD] hover:text-[#F06D78] transition-colors cursor-pointer"
                            aria-label={`Delete task ${task.title}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {task.ai_result && (
                        <div className="ml-8 rounded-lg border border-[#368BFF]/30 bg-[#161A22] px-3 py-2 text-xs text-[#E8F0FF]">
                          <span className="font-semibold text-[#5BA2FF]">Kitsu AI: </span>
                          {task.ai_result}
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
