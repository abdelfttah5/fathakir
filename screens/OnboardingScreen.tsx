import { useEffect, useState, type FormEvent } from 'react';
import { isMockMode } from '../firebaseConfig';
import {
  createGroupInFirestore, joinGroupInFirestore, loginGuestUser, readInvite,
} from '../services/firebase';
import type { Group, User } from '../types';

interface Props {
  user: User | null;
  inviteCode: string | null;
  onLogin: (user: User) => void;
  onGroup: (group: Group) => void;
  onClose: () => void;
  isDarkMode: boolean;
}

export default function OnboardingScreen({ user, inviteCode, onLogin, onGroup, onClose, isDarkMode }: Props) {
  const [name, setName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [code, setCode] = useState(inviteCode || '');
  const [action, setAction] = useState<'create' | 'join'>(inviteCode ? 'join' : 'create');
  const [invitedGroup, setInvitedGroup] = useState('');
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || !inviteCode || isMockMode) return;
    let cancelled = false;
    setChecking(true);
    readInvite(inviteCode).then(invite => {
      if (cancelled) return;
      setInvitedGroup(invite?.groupName || '');
      if (!invite) setError('رابط الدعوة غير صالح. اطلب من مشرف المجموعة رابطًا جديدًا.');
    }).catch(() => {
      if (!cancelled) setError('تعذر التحقق من الدعوة. تأكد من الاتصال بالإنترنت.');
    }).finally(() => {
      if (!cancelled) setChecking(false);
    });
    return () => { cancelled = true; };
  }, [user?.id, inviteCode]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!user) {
        if (name.trim()) onLogin(await loginGuestUser(name));
        return;
      }
      if (action === 'create') {
        if (groupName.trim()) onGroup(await createGroupInFirestore(groupName.trim(), user));
      } else {
        const found = await joinGroupInFirestore(code.trim().toUpperCase(), user);
        if (!found) {
          setError('رمز الدعوة غير صالح. اطلب من مشرف المجموعة رابطًا جديدًا.');
          return;
        }
        onGroup(found);
      }
    } catch (error) {
      console.error(error);
      setError('تعذر حفظ طلبك. تأكد من الاتصال بالإنترنت وحاول مجددًا.');
    } finally {
      setBusy(false);
    }
  }

  const field = `w-full rounded-xl border p-3 ${isDarkMode ? 'bg-slate-900 border-slate-600' : 'bg-slate-50 border-slate-200'}`;

  return (
    <section dir="rtl" className={`m-4 rounded-3xl border p-6 shadow-sm ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-slate-100'}`}>
      <h1 className="text-2xl font-bold mb-5">{!user ? 'مرحبًا بك في فَذَكِّر' : inviteCode ? 'دعوة للانضمام' : 'الأسرة والأصدقاء'}</h1>

      {user && isMockMode ? (
        <p className="text-sm">تفعيل Firebase مطلوب لإنشاء مجموعة ومتابعتها على أكثر من جهاز.</p>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          {!user ? (
            <label className="block space-y-2">
              <span>الاسم الذي سيظهر للأعضاء</span>
              <input className={field} autoComplete="nickname" value={name} onChange={event => setName(event.target.value)} required maxLength={80} />
            </label>
          ) : (
            <>
              {!inviteCode && (
                <div className="flex gap-2">
                  <button type="button" aria-pressed={action === 'create'} onClick={() => { setAction('create'); setError(''); }} className="flex-1 rounded-xl border p-2 aria-pressed:border-emerald-500 aria-pressed:font-bold">إنشاء مجموعة</button>
                  <button type="button" aria-pressed={action === 'join'} onClick={() => { setAction('join'); setError(''); }} className="flex-1 rounded-xl border p-2 aria-pressed:border-emerald-500 aria-pressed:font-bold">الانضمام برمز</button>
                </div>
              )}
              {action === 'create' ? (
                <label className="block space-y-2">
                  <span>اسم المجموعة</span>
                  <input className={field} placeholder="مثال: عائلتي" value={groupName} onChange={event => setGroupName(event.target.value)} required maxLength={80} />
                </label>
              ) : inviteCode ? (
                <p>{checking ? 'جارٍ التحقق من الدعوة…' : invitedGroup ? `دُعيت للانضمام إلى «${invitedGroup}».` : 'الانضمام باستخدام رابط الدعوة الحالي.'}</p>
              ) : (
                <label className="block space-y-2">
                  <span>رمز الدعوة</span>
                  <input dir="ltr" className={field} value={code} onChange={event => setCode(event.target.value)} required autoComplete="off" maxLength={64} />
                </label>
              )}
            </>
          )}
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
          <button type="submit" disabled={busy || checking} className="w-full rounded-xl bg-emerald-700 p-3 font-bold text-white disabled:opacity-50">
            {busy ? 'جارٍ الاتصال…' : !user ? 'متابعة' : action === 'create' ? 'إنشاء المجموعة' : 'الانضمام إلى المجموعة'}
          </button>
        </form>
      )}

      {user && (
        <button type="button" disabled={busy} onClick={onClose} className="mt-4 w-full rounded-xl border p-2 text-sm disabled:opacity-50">
          {inviteCode ? 'تخطي الدعوة' : 'رجوع'}
        </button>
      )}
    </section>
  );
}
