
import * as React from 'react';
import { useState } from 'react';
import { User, Group, ActivityLog, LocationPoint } from '../types';
import { createGoogleMeetEvent } from '../services/api';
import { isInviteCode, updateGroupCode } from '../services/firebase';
import FamilyTasks from '../components/FamilyTasks';

interface GroupScreenProps {
  user: User;
  group: Group;
  members: User[];
  logs: ActivityLog[];
  locationPoints: LocationPoint[];
  googleAccessToken: string | null;
  setGoogleAccessToken: (token: string) => void;
  onLeaveGroup: () => void;
  leaving: boolean;
  sharingEnabled: boolean;
  onShareChange: (enabled: boolean) => void;
  onInviteChanged: (code: string) => void;
  isDarkMode?: boolean;
}

const GroupScreen: React.FC<GroupScreenProps> = ({ 
  user, group, members, logs, locationPoints, onLeaveGroup, leaving,
  sharingEnabled, onShareChange, onInviteChanged, isDarkMode = false,
}) => {
  const [subTab, setSubTab] = useState<'tasks' | 'activity' | 'members' | 'locations' | 'meet'>('tasks');
  const [isScheduling, setIsScheduling] = useState(false);
  const [savingInvite, setSavingInvite] = useState(false);
  const [inviteMessage, setInviteMessage] = useState('');
  const isAdmin = group.adminId === user.id;
  const inviteCode = group.inviteCode && isInviteCode(group.inviteCode) ? group.inviteCode : null;

  async function handleGenerateInvite() {
    if (savingInvite || (inviteCode && !window.confirm('إنشاء رابط جديد يلغي رابط الدعوة الحالي. هل تريد المتابعة؟'))) return;
    setSavingInvite(true);
    setInviteMessage('');
    try {
      onInviteChanged(await updateGroupCode(group.id));
      setInviteMessage('رابط الدعوة الجديد جاهز للمشاركة.');
    } catch (error) {
      console.error(error);
      setInviteMessage('تعذر إنشاء رابط الدعوة. حاول مرة أخرى.');
    } finally {
      setSavingInvite(false);
    }
  }

  function getFullInviteLink() {
    if (!inviteCode) return '';
    const url = new URL(window.location.pathname, window.location.origin);
    url.searchParams.set('inviteCode', inviteCode);
    return url.href;
  }

  const handleCopyLinkOnly = async () => {
    const link = getFullInviteLink();
    if (!link) {
        alert("يرجى إنشاء رمز دعوة أولاً!");
        return;
    }

    try {
      await navigator.clipboard.writeText(link);
      setInviteMessage('تم نسخ رابط الدعوة.');
    } catch {
      setInviteMessage('انسخ الرابط من الحقل الظاهر أدناه.');
    }
  };

  const handleShareLink = async () => {
    const link = getFullInviteLink();
    if (!link) {
        alert("يرجى إنشاء رمز دعوة أولاً!");
        return;
    }
    
    const shareData = {
      title: `دعوة للانضمام إلى مجموعة ${group.name}`,
      text: `انضم لمجموعتي "${group.name}" في تطبيق فذكر باستخدام الرمز: ${inviteCode}`,
      url: link,
    };

    if (navigator.share) {
        try {
            await navigator.share(shareData);
        } catch (err) {
            console.log("Native share cancelled");
        }
    } else {
        handleCopyLinkOnly();
    }
  };

  const handleCreateMeet = async (type: 'NOW' | 'SCHEDULED') => {
    setIsScheduling(true);
    const startTime = new Date().toISOString();
    const link = await createGoogleMeetEvent(`مكالمة مجموعة ${group.name || 'العائلة'}`, startTime, 60, "simulated-token");

    if (link) {
        if (type === 'NOW') {
            window.open(link, '_blank');
        } else {
            alert(`تم جدولة المكالمة. الرابط: ${link}`);
        }
    } else {
        alert("حدث خطأ أثناء إنشاء الرابط.");
    }
    setIsScheduling(false);
  };

  const handleLeave = () => {
    if (confirm("هل أنت متأكد من مغادرة المجموعة؟ ستفقد الوصول إلى النشاط والمواقع.")) {
       if (onLeaveGroup) onLeaveGroup();
    }
  };

  const formatTimeAgo = (timestamp: number) => {
    const diff = Date.now() - timestamp;
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return `منذ ${mins} دقيقة`;
    const hours = Math.floor(mins / 60);
    return `منذ ${hours} ساعة`;
  };

  const theme = {
    card: isDarkMode ? 'bg-[#2a2a2a] border-[#333]' : 'bg-white border-slate-100',
    text: isDarkMode ? 'text-gray-200' : 'text-slate-800',
    subText: isDarkMode ? 'text-gray-400' : 'text-slate-500',
    tabActive: isDarkMode ? 'bg-[#333] text-white shadow-sm' : 'bg-white text-slate-800 shadow-sm',
    tabInactive: isDarkMode ? 'text-gray-500 hover:text-gray-300' : 'text-slate-500 hover:text-slate-700',
    tabBar: isDarkMode ? 'bg-[#1e1e1e]' : 'bg-slate-200',
    emptyState: isDarkMode ? 'bg-[#2a2a2a] border-slate-700 text-gray-500' : 'bg-white border-slate-200 text-slate-400',
    inactiveBtn: isDarkMode ? 'bg-[#333] text-gray-400 border-gray-600' : 'bg-slate-100 text-slate-500 border-slate-200'
  };

  const safeLogs = Array.isArray(logs) ? logs : [];

  return (
    <div dir="rtl" className="p-4">

      {/* Tabs */}
      <div className={`flex p-1 rounded-xl mb-6 overflow-x-auto no-scrollbar ${theme.tabBar}`}>
        <button onClick={() => setSubTab('tasks')} className={`flex-1 min-w-[58px] py-2 text-sm font-bold rounded-lg ${subTab === 'tasks' ? theme.tabActive : theme.tabInactive}`}>المهام</button>
        <button onClick={() => setSubTab('activity')} className={`flex-1 min-w-[58px] py-2 text-sm font-bold rounded-lg transition-all ${subTab === 'activity' ? theme.tabActive : theme.tabInactive}`}>النشاط</button>
        <button onClick={() => setSubTab('members')} className={`flex-1 min-w-[58px] py-2 text-sm font-bold rounded-lg transition-all ${subTab === 'members' ? theme.tabActive : theme.tabInactive}`}>الأعضاء</button>
        <button onClick={() => setSubTab('locations')} className={`flex-1 min-w-[58px] py-2 text-sm font-bold rounded-lg transition-all ${subTab === 'locations' ? theme.tabActive : theme.tabInactive}`}>مواقع</button>
        <button onClick={() => setSubTab('meet')} className={`flex-1 min-w-[58px] py-2 text-sm font-bold rounded-lg transition-all ${subTab === 'meet' ? theme.tabActive : theme.tabInactive}`}>مكالمة</button>
      </div>

      {subTab === 'tasks' && <FamilyTasks groupId={group.id} userId={user.id} members={members} isAdmin={isAdmin} isDarkMode={isDarkMode} />}

      {/* ACTIVITY */}
      {subTab === 'activity' && (
        <div className="space-y-4">
          <label className={`flex items-start gap-3 rounded-xl border p-4 ${theme.card}`}>
            <input className="mt-1 h-4 w-4 accent-emerald-600" type="checkbox" checked={sharingEnabled}
              onChange={event => onShareChange(event.target.checked)} />
            <span>
              <span className="block text-sm font-bold">مشاركة أنشطتي الجديدة مع هذه المجموعة</span>
              <span className={`block mt-1 text-xs ${theme.subText}`}>تُشارك عناوين الأذكار والعبادات والأعمال التي تسجّلها وأنت في هذه المجموعة.</span>
            </span>
          </label>
          {safeLogs.length === 0 ? (
            <div className={`text-center py-8 rounded-xl border border-dashed ${theme.emptyState}`}>
               لا يوجد نشاط مشترك بعد.
            </div>
          ) : (
            safeLogs.map((log) => (
               <div key={log.id || Math.random()} className={`p-4 rounded-xl border shadow-sm animate-fade-in ${theme.card}`}>
                  <div className="flex justify-between">
                     <h4 className={`font-bold text-sm ${theme.text}`}>{log.userName || 'عضو'}</h4>
                     <span className={`text-xs ${theme.subText}`}>{formatTimeAgo(log.timestamp)}</span>
                  </div>
                  <p className={`text-sm mt-1 ${isDarkMode ? 'text-gray-300' : 'text-slate-600'}`}>{log.summary}</p>
                  {log.category && (
                    <span className={`inline-block mt-2 text-[10px] px-2 py-0.5 rounded ${isDarkMode ? 'bg-emerald-900/30 text-emerald-400' : 'bg-emerald-50 text-emerald-600'}`}>
                       {log.category === 'STUDY' ? 'دراسة' : log.category === 'WELLBEING' ? 'ترويح' : 'عمل خير'}
                    </span>
                  )}
               </div>
            ))
          )}
        </div>
      )}

      {/* LOCATIONS */}
      {subTab === 'locations' && (
        <div className="space-y-4">
          <div className={`p-4 border rounded-xl text-sm mb-2 ${isDarkMode ? 'bg-blue-900/20 border-blue-800 text-blue-300' : 'bg-blue-50 border-blue-100 text-blue-800'}`}>
            ℹ️ تعرض هنا المواقع الأخيرة للأعضاء الذين سمحوا بمشاركة موقعهم معك.
          </div>
          
          {members.filter(m => m.id !== user.id).length === 0 && (
             <p className={`text-center py-4 ${theme.subText}`}>لا يوجد أعضاء آخرون.</p>
          )}

          {members.map(m => {
             const loc = locationPoints.find(p => p.userId === m.id);
             if (!loc && m.id !== user.id) return null; 
             
             return (
               <div key={m.id || Math.random()} className={`p-4 rounded-xl border flex items-center justify-between ${theme.card}`}>
                  <div className="flex items-center gap-3">
                     <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${isDarkMode ? 'bg-[#333] text-gray-300' : 'bg-slate-100 text-slate-600'}`}>{m.name ? m.name[0] : '?'}</div>
                     <div>
                       <p className={`font-bold ${theme.text}`}>{m.name} {m.id === user.id ? '(أنت)' : ''}</p>
                       {loc ? (
                          <p className="text-xs text-emerald-600">
                            {formatTimeAgo(loc.timestamp)} • {loc.accuracyLabel}
                          </p>
                       ) : (
                          <p className={`text-xs ${theme.subText}`}>لم يشارك الموقع</p>
                       )}
                     </div>
                  </div>
                  {loc && (
                    <a 
                      href={`https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className={`w-10 h-10 rounded-full flex items-center justify-center ${isDarkMode ? 'bg-blue-900/30 text-blue-400' : 'bg-blue-50 text-blue-600'}`}
                    >
                      🗺️
                    </a>
                  )}
               </div>
             );
          })}
        </div>
      )}

      {/* MEMBERS */}
      {subTab === 'members' && (
        <div className="space-y-4">
           <h3 className={`font-bold ${theme.text}`}>أعضاء المجموعة ({members.length})</h3>

           {members.length <= 1 && (
             <div className={`p-6 border rounded-xl text-center ${isDarkMode ? 'bg-[#2a2a2a] border-[#333]' : 'bg-slate-50 border-slate-100'}`}>
               <div className="text-4xl mb-3">👋</div>
               <p className={`font-bold mb-2 ${theme.text}`}>المجموعة هادئة!</p>
               <p className={`text-sm mb-4 ${theme.subText}`}>لم ينضم أحد بعد. شارك الرمز لدعوة عائلتك.</p>
             </div>
           )}
           <div className="space-y-2">
             {members.map(m => (
               <div key={m.id || Math.random()} className={`flex items-center gap-3 p-3 rounded-xl border ${theme.card}`}>
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${isDarkMode ? 'bg-emerald-900/50 text-emerald-400' : 'bg-emerald-100 text-emerald-700'}`}>{m.name ? m.name[0] : '?'}</div>
                  <span className={`font-bold ${theme.text}`}>{m.name} {m.id === user.id ? '(أنت)' : ''}</span>
                  {(m.isAdmin || (group.id && m.id === group.adminId)) && <span className={`mr-auto text-[10px] px-2 py-1 rounded ${isDarkMode ? 'bg-[#333] text-gray-400' : 'bg-slate-100 text-slate-500'}`}>مشرف</span>}
               </div>
             ))}
           </div>
           
           {isAdmin && (
             <section className={`mt-8 space-y-3 rounded-xl border p-4 ${theme.card}`}>
               <h3 className="font-bold">دعوة الأسرة أو الأصدقاء</h3>
               {inviteCode && (
                 <>
                   <label className="block text-sm">
                     رابط الدعوة
                     <input dir="ltr" readOnly value={getFullInviteLink()} onFocus={event => event.target.select()}
                       className={`mt-1 w-full rounded-lg border p-2 text-xs ${theme.inactiveBtn}`} />
                   </label>
                   <div className="grid grid-cols-2 gap-2">
                     <button onClick={handleShareLink} className="rounded-xl bg-emerald-700 p-2 text-sm font-bold text-white">مشاركة الرابط</button>
                     <button onClick={handleCopyLinkOnly} className="rounded-xl border p-2 text-sm font-bold">نسخ الرابط</button>
                   </div>
                   <p className={`text-xs break-all ${theme.subText}`}>رمز الانضمام <bdi className="font-mono select-all">{inviteCode}</bdi></p>
                 </>
               )}
               <button onClick={handleGenerateInvite} disabled={savingInvite} className="w-full rounded-xl border p-2 text-sm font-bold disabled:opacity-50">
                 {savingInvite ? 'جارٍ الحفظ…' : inviteCode ? 'تجديد الرابط' : 'إنشاء رابط دعوة'}
               </button>
               {inviteMessage && <p role="status" className="text-sm">{inviteMessage}</p>}
             </section>
           )}

           <button onClick={handleLeave} disabled={leaving}
             className="w-full rounded-xl border border-red-200 p-3 text-sm font-bold text-red-500 disabled:opacity-50">
             {leaving ? 'جارٍ المغادرة…' : 'مغادرة المجموعة'}
           </button>
        </div>
      )}

      {/* MEET */}
      {subTab === 'meet' && (
        <div className="space-y-6 text-center">
             <div className="py-10">
               <div className="text-4xl mb-4">📹</div>
               <p className={`mb-6 ${theme.subText}`}>بدء مكالمة فيديو مع أعضاء المجموعة عبر Google Meet</p>
               
               <div className="grid grid-cols-2 gap-3">
                   <button onClick={() => handleCreateMeet('NOW')} disabled={isScheduling} className="py-6 bg-blue-600 text-white rounded-2xl font-bold shadow-lg shadow-blue-200/50 flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform">
                     <span className="text-2xl">⚡</span><span>مكالمة الآن</span>
                   </button>
                   <button onClick={() => handleCreateMeet('SCHEDULED')} disabled={isScheduling} className={`py-6 border-2 rounded-2xl font-bold flex flex-col items-center justify-center gap-2 active:scale-95 transition-transform ${isDarkMode ? 'bg-[#2a2a2a] border-blue-800 text-blue-400' : 'bg-white text-blue-600 border-blue-100'}`}>
                     <span className="text-2xl">📅</span><span>جدولة</span>
                   </button>
               </div>
             </div>
        </div>
      )}
    </div>
  );
};

export default GroupScreen;
