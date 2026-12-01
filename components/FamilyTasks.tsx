import { useEffect, useState, type FormEvent } from 'react';
import { addFamilyTask, setTaskCompletion, subscribeToTaskCompletions, subscribeToTasks } from '../services/firebase';
import type { FamilyTask, FamilyTaskCategory, TaskCompletion, User } from '../types';

const categories: Record<FamilyTaskCategory, { label: string; example: string }> = {
  DHIKR: { label: 'تسبيح وذكر', example: 'مثال: التسبيح ٣٣ مرة' },
  SADAQAH: { label: 'صدقة', example: 'مثال: صدقة بنية مشتركة' },
  GOOD_DEED: { label: 'عمل صالح', example: 'مثال: صلة الرحم' },
};

interface Props {
  groupId: string;
  userId: string;
  members: User[];
  isAdmin: boolean;
  isDarkMode: boolean;
}

export default function FamilyTasks({ groupId, userId, members, isAdmin, isDarkMode }: Props) {
  const [tasks, setTasks] = useState<FamilyTask[]>();
  const [completions, setCompletions] = useState<TaskCompletion[]>();
  const [category, setCategory] = useState<FamilyTaskCategory>('DHIKR');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    const fail = (error: Error) => {
      console.error(error);
      setLoadError(true);
    };
    const stopTasks = subscribeToTasks(groupId, setTasks, fail);
    const stopCompletions = subscribeToTaskCompletions(groupId, setCompletions, fail);
    return () => {
      stopTasks();
      stopCompletions();
    };
  }, [groupId]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError('');
    try {
      await addFamilyTask(groupId, { title: title.trim(), category });
      setTitle('');
    } catch (error) {
      console.error(error);
      setError('تعذرت إضافة المهمة. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  async function complete(taskId: string, next: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await setTaskCompletion(groupId, taskId, userId, next);
    } catch (error) {
      console.error(error);
      setError('تعذر تحديث إنجاز المهمة. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  const card = `rounded-2xl border p-4 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-200'}`;
  const field = `w-full rounded-xl border p-3 ${isDarkMode ? 'bg-slate-900 border-slate-600' : 'bg-slate-50 border-slate-200'}`;

  return (
    <section className="space-y-4">
      {isAdmin && (
        <form onSubmit={create} className={`${card} space-y-3`}>
          <h3 className="font-bold">إضافة مهمة مشتركة</h3>
          <label className="block space-y-1">
            <span className="text-sm">نوع المهمة</span>
            <select className={field} value={category} onChange={event => setCategory(event.target.value as FamilyTaskCategory)}>
              {Object.entries(categories).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm">عنوان المهمة</span>
            <input className={field} placeholder={categories[category].example} value={title} onChange={event => setTitle(event.target.value)} maxLength={120} required />
          </label>
          <button disabled={busy || !title.trim()} className="w-full rounded-xl bg-emerald-700 py-2.5 font-bold text-white disabled:opacity-50">إضافة المهمة</button>
        </form>
      )}

      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {loadError ? (
        <p role="alert" className={card}>تعذّر تحميل المهام. افتح التبويب مرة أخرى للمحاولة.</p>
      ) : !tasks || !completions ? (
        <p role="status" className={card}>جارٍ تحميل المهام…</p>
      ) : tasks.length === 0 ? (
        <p className={card}>لا توجد مهام مشتركة حتى الآن.</p>
      ) : tasks.map(task => {
        const doneIds = new Set(completions.filter(item => item.taskId === task.id).map(item => item.userId));
        const doneMembers = members.filter(member => doneIds.has(member.id));
        const done = doneIds.has(userId);
        return (
          <article key={task.id} className={card}>
            <p className="text-xs opacity-70">{categories[task.category].label}</p>
            <h3 className="my-1 font-bold break-words">{task.title}</h3>
            <p className="mb-3 text-sm">
              {doneMembers.length ? `أتمّها: ${doneMembers.map(member => member.name).join('، ')}` : 'لم يُسجّل إنجاز بعد.'}
            </p>
            <button
              aria-pressed={done}
              disabled={busy}
              onClick={() => complete(task.id, !done)}
              className={`rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50 ${done ? 'border border-emerald-500' : 'bg-emerald-700 text-white'}`}
            >
              {done ? '✓ تم الإنجاز · تراجع' : 'تسجيل الإنجاز'}
            </button>
          </article>
        );
      })}
    </section>
  );
}
