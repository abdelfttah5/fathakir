import * as React from 'react';
import { useState, useEffect } from 'react';
import { Navigation } from './components/Navigation';
import { Header } from './components/Header';
import TodayScreen from './screens/TodayScreen';
import DhikrScreen from './screens/DhikrScreen';
import QuranScreen from './screens/QuranScreen';
import GroupScreen from './screens/GroupScreen';
import OnboardingScreen from './screens/OnboardingScreen';
import { User, Group, ActivityLog, ActivityType, LocationSettings, LocationPoint } from './types';
import {
  subscribeToLogs, subscribeToMembers, subscribeToLocations, logActivityToFirestore,
  updateLocationInFirestore, logoutUser, observeAuthState, leaveGroupInFirestore, getUserGroups,
} from './services/firebase';

const privateSpace = { id: 'guest_space', name: 'مساحتي الخاصة', timezone: 'Asia/Muscat' };
const personalLogKey = 'f_logs';

function getPersonalLogs(userId: string): ActivityLog[] {
  try {
    const logs = JSON.parse(localStorage.getItem(personalLogKey) || '[]');
    return logs.filter((log: ActivityLog) => log.userId === userId);
  } catch {
    return [];
  }
}

const ScrollWrapper = ({ children }: { children?: React.ReactNode }) => (
  <div className="h-full overflow-y-auto no-scrollbar pb-20">
    {children}
  </div>
);

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [groups, setGroups] = useState<Group[]>([]);
  const [activeGroupId, setActiveGroupId] = useState('');
  const [groupListLoading, setGroupListLoading] = useState(false);
  const [groupListError, setGroupListError] = useState(false);
  const [groupLoadAttempt, setGroupLoadAttempt] = useState(0);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [inviteCode, setInviteCode] = useState(() => new URLSearchParams(location.search).get('inviteCode')?.trim().toUpperCase() || null);
  const [activeTab, setActiveTab] = useState(inviteCode ? 'group' : 'today');
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [showStartupDua, setShowStartupDua] = useState(true);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [personalLogs, setPersonalLogs] = useState<ActivityLog[]>([]);
  const [groupData, setGroupData] = useState<{ id: string; logs: ActivityLog[]; members: User[]; locations: LocationPoint[]; error: boolean }>();
  const [leaving, setLeaving] = useState(false);

  const [locationSettings, setLocationSettings] = useState<LocationSettings>({
    userId: '', mode: 'OFF', visibility: 'ALL', selectedUserIds: [], accuracy: 'APPROX', pauseUntil: null,
  });
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);

  const group = groups.find(item => item.id === activeGroupId);
  const data = group && groupData?.id === group.id ? groupData : undefined;
  const shareKey = user && group ? `fathakkir_share_${user.id}_${group.id}` : null;
  const [sharing, setSharing] = useState<{ key: string; enabled: boolean }>();
  const sharingEnabled = !!shareKey && (sharing?.key === shareKey ? sharing.enabled : localStorage.getItem(shareKey) === 'true');

  useEffect(() => observeAuthState(account => {
    setUser(account);
    setAuthReady(true);
  }), []);

  useEffect(() => {
    if (!user) return;
    const uid = user.id;
    let cancelled = false;
    setPersonalLogs(getPersonalLogs(uid));
    setGroupListLoading(true);
    setGroupListError(false);
    getUserGroups(uid).then(items => {
      if (cancelled) return;
      const selected = localStorage.getItem(`fathakkir_group_${uid}`);
      setGroups(items);
      setActiveGroupId(items.find(item => item.id === selected)?.id || items[0]?.id || '');
    }).catch(error => {
      console.error(error);
      if (!cancelled) setGroupListError(true);
    }).finally(() => {
      if (!cancelled) setGroupListLoading(false);
    });
    return () => { cancelled = true; };
  }, [user?.id, groupLoadAttempt]);

  useEffect(() => {
    if (!group) return;
    const id = group.id;
    const empty = { id, members: [], logs: [], locations: [], error: false };
    setGroupData(empty);
    const fail = (error: Error) => {
      console.error(error);
      setGroupData(previous => ({ ...(previous?.id === id ? previous : empty), error: true }));
    };
    const unsubMembers = subscribeToMembers(id, members => setGroupData(previous => ({ ...(previous?.id === id ? previous : empty), members })), fail);
    const unsubLogs = subscribeToLogs(id, logs => setGroupData(previous => ({ ...(previous?.id === id ? previous : empty), logs })), fail);
    const unsubLocations = subscribeToLocations(id, locations => setGroupData(previous => ({ ...(previous?.id === id ? previous : empty), locations })), fail);
    return () => { unsubMembers(); unsubLogs(); unsubLocations(); };
  }, [group?.id]);

  useEffect(() => {
    if (!toastMsg) return;
    const timeout = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(timeout);
  }, [toastMsg]);

  function updateGroupSelection(id: string) {
    if (!user) return;
    setActiveGroupId(id);
    if (id !== activeGroupId) setLocationSettings(previous => ({ ...previous, mode: 'OFF' }));
    localStorage.setItem(`fathakkir_group_${user.id}`, id);
  }

  function dismissGroupForm() {
    if (inviteCode) {
      const url = new URL(window.location.href);
      url.searchParams.delete('inviteCode');
      url.searchParams.delete('d');
      window.history.replaceState(null, '', url);
      setInviteCode(null);
    }
    setShowGroupForm(false);
  }

  function handleGroup(next: Group) {
    setGroups(previous => [...previous.filter(item => item.id !== next.id), next]);
    updateGroupSelection(next.id);
    dismissGroupForm();
    setActiveTab('group');
  }

  async function handleLogout() {
    if (window.confirm('هل أنت متأكد من تسجيل الخروج؟ إذا كنت تستخدم الاسم فقط فقد تفقد الوصول إلى مجموعاتك.')) {
      await logoutUser();
      localStorage.removeItem('fathakkir_guest_fallback');
      window.location.reload();
    }
  }

  async function handleLeaveGroup() {
    if (!user || !group || leaving) return;
    setLeaving(true);
    try {
      await leaveGroupInFirestore(user.id, group.id);
      const next = groups.filter(item => item.id !== group.id);
      setGroups(next);
      updateGroupSelection(next[0]?.id || '');
    } catch (error) {
      console.error(error);
      setToastMsg('تعذرت مغادرة المجموعة. حاول مرة أخرى.');
    } finally {
      setLeaving(false);
    }
  }

  function handleResetData() {
    if (window.confirm('تحذير: سيتم مسح جميع بيانات التطبيق المحلية وإعادته لحالته الأصلية. هل أنت متأكد؟')) {
      localStorage.clear();
      window.location.reload();
    }
  }

  async function addLog(type: ActivityType, summary: string, details?: string, category?: ActivityLog['category']) {
    if (!user) return;
    const log: ActivityLog = {
      id: crypto.randomUUID(), userId: user.id, userName: user.name, type,
      summary, details, category, timestamp: Date.now(),
    };
    try {
      const all: ActivityLog[] = JSON.parse(localStorage.getItem(personalLogKey) || '[]');
      localStorage.setItem(personalLogKey, JSON.stringify([...all, log]));
      setPersonalLogs(previous => [...previous, log]);
    } catch (error) {
      console.error(error);
      setToastMsg('تعذر حفظ النشاط على هذا الجهاز.');
      return;
    }
    if (group && sharingEnabled) {
      try {
        await logActivityToFirestore(group.id, log);
      } catch (error) {
        console.error(error);
        setToastMsg('حُفظ النشاط على جهازك. تعذرت مشاركته مع المجموعة.');
        return;
      }
    }
    setToastMsg('✅ تم تسجيل النشاط');
  }

  async function updateMyLocation(lat: number, lng: number, accuracyLabel: 'تقريبي' | 'دقيق') {
    if (!user || !group) return;
    try {
      const round = (coordinate: number) => accuracyLabel === 'تقريبي' ? Math.round(coordinate * 100) / 100 : coordinate;
      await updateLocationInFirestore(group.id, {
        userId: user.id, lat: round(lat), lng: round(lng), accuracyLabel, timestamp: Date.now(),
      });
    } catch (error) {
      console.error(error);
      setToastMsg('تعذرت مشاركة الموقع.');
    }
  }

  function renderScreen() {
    if (!authReady || (activeTab === 'group' && user && groupListLoading)) {
      return <p role="status" className="p-6 text-center">جارٍ التحميل…</p>;
    }
    if (!user || (activeTab === 'group' && (inviteCode || showGroupForm))) {
      return (
        <ScrollWrapper>
          <OnboardingScreen
            key={inviteCode || 'groups'} user={user} inviteCode={inviteCode} isDarkMode={isDarkMode}
            onLogin={setUser} onGroup={handleGroup} onClose={dismissGroupForm}
          />
        </ScrollWrapper>
      );
    }
    switch (activeTab) {
      case 'today':
        return (
          <ScrollWrapper>
            <TodayScreen
              user={user} group={group || privateSpace} logs={personalLogs} members={data?.members || []}
              addLog={addLog} locationSettings={locationSettings}
              updateLocationSettings={settings => setLocationSettings(previous => ({ ...previous, ...settings }))}
              updateMyLocation={updateMyLocation} onNavigate={setActiveTab} isDarkMode={isDarkMode}
            />
          </ScrollWrapper>
        );
      case 'dhikr':
        return <ScrollWrapper><DhikrScreen user={user} addLog={addLog} isDarkMode={isDarkMode} /></ScrollWrapper>;
      case 'read':
        return <QuranScreen user={user} addLog={addLog} isDarkMode={isDarkMode} />;
      case 'group':
        return (
          <ScrollWrapper>
            <div dir="rtl" className="px-4 pt-4 space-y-3">
              {groupListError && (
                <div role="alert" className="rounded-xl border p-3 text-sm">
                  تعذر تحميل مجموعاتك. <button onClick={() => setGroupLoadAttempt(previous => previous + 1)} className="underline font-bold">إعادة المحاولة</button>
                </div>
              )}
              {group && (
                <label className="block text-sm font-bold">
                  مجموعاتي
                  <select value={group.id} onChange={event => updateGroupSelection(event.target.value)} disabled={leaving}
                    className={`mt-2 w-full rounded-xl border p-3 ${isDarkMode ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-200'}`}>
                    {groups.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
                  </select>
                </label>
              )}
              <button onClick={() => setShowGroupForm(true)} className="w-full rounded-xl border border-emerald-500 p-3 text-sm font-bold">
                إنشاء مجموعة أو الانضمام إليها
              </button>
              {data?.error && <p role="alert" className="text-sm text-red-500">تعذّر تحميل بعض بيانات المجموعة.</p>}
            </div>
            {group && (
              <GroupScreen
                key={group.id} user={user} group={group} members={data?.members || []} logs={data?.logs || []}
                locationPoints={data?.locations || []}
                googleAccessToken={googleAccessToken} setGoogleAccessToken={setGoogleAccessToken}
                onLeaveGroup={handleLeaveGroup} leaving={leaving} isDarkMode={isDarkMode}
                sharingEnabled={sharingEnabled}
                onShareChange={enabled => {
                  if (!shareKey) return;
                  localStorage.setItem(shareKey, String(enabled));
                  setSharing({ key: shareKey, enabled });
                }}
                onInviteChanged={code => setGroups(previous => previous.map(item =>
                  item.id === group.id ? { ...item, inviteCode: code } : item
                ))}
              />
            )}
          </ScrollWrapper>
        );
      default:
        return null;
    }
  }

  const safeName = user?.name || 'مستخدم';
  const initial = safeName.length > 0 ? safeName[0] : 'م';

  return (
    <div className={`h-[100dvh] w-full flex flex-col overflow-hidden transition-colors duration-300 font-sans ${isDarkMode ? 'bg-slate-900 text-slate-100' : 'bg-gradient-to-b from-sky-100 via-sky-50 to-white text-slate-900'}`}>
      
      {showStartupDua && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-6 animate-fade-in" style={{zIndex: 9999}}>
          <div className={`w-full max-w-sm rounded-3xl p-8 shadow-2xl text-center relative overflow-hidden ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-slate-800'}`}>
             <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-emerald-400 via-teal-500 to-emerald-600"></div>
             <div className="text-4xl mb-6 opacity-80">🤲</div>
             <p className="text-xl md:text-2xl font-bold font-amiri leading-loose mb-8 text-emerald-800 dark:text-emerald-400">
               اللَّهُمَّ اغْفِرْ لِوَالِدَيَّ وَارْحَمْهُمَا، كَمَا رَبَّيَانِي صَغِيرًا، وَاغْفِرْ لِأَمْوَاتِنَا وَأَمْوَاتِ الْمُسْلِمِينَ
             </p>
             <button 
               onClick={() => setShowStartupDua(false)}
               className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-lg shadow-lg shadow-emerald-200/50 transition-all active:scale-95"
             >
               آمين
             </button>
          </div>
        </div>
      )}

      <div className="shrink-0 z-50">
        <Header 
          userInitials={initial} 
          onInfoClick={() => setShowInfoModal(true)}
          isDarkMode={isDarkMode}
          toggleDarkMode={() => setIsDarkMode(!isDarkMode)}
        />
      </div>
      
      <main className="flex-1 w-full max-w-md mx-auto relative overflow-hidden">
        {renderScreen()}
      </main>

      <Navigation activeTab={activeTab} onTabChange={setActiveTab} />

      {toastMsg && (
        <div className="fixed bottom-20 left-1/2 transform -translate-x-1/2 bg-slate-800 text-white px-6 py-3 rounded-full shadow-lg z-[100] animate-fade-in text-sm font-bold flex items-center gap-2">
          <span>{toastMsg}</span>
        </div>
      )}

      {showInfoModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in" onClick={() => setShowInfoModal(false)}>
          <div className={`w-full max-w-sm rounded-3xl p-8 text-center shadow-2xl relative overflow-hidden ${isDarkMode ? 'bg-slate-800 text-white' : 'bg-white text-slate-800'}`} onClick={e => e.stopPropagation()}>
            <div className="absolute top-0 left-0 right-0 h-32 bg-sky-600 opacity-10 rounded-b-[50%]" style={{zIndex: 0}}></div>
            <div className="relative z-10">
               <div className={`w-28 h-28 mx-auto mb-6 rounded-full p-2 shadow-lg flex items-center justify-center border-4 ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-sky-50 text-sky-600'}`}>
                  <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'%3E%3Cpath fill='%2310b981' d='M256 0C114.6 0 0 114.6 0 256s114.6 256 256 256 256-114.6 256-256S397.4 0 256 0zM128 384c0-35.3 28.7-64 64-64h64c35.3 0 64 28.7 64 64H128zm128-96h-64c-17.7 0-32-14.3-32-32s14.3-32 32-32h64c17.7 0 32 14.3 32 32s-14.3 32-32 32zM362.7 253.9c-7.5-6.1-13.9-13.3-18.8-21.3l-20.8-33.4c-7.6-12.2-11.6-26.3-11.6-40.7 0-44.1 35.9-80 80-80 9.7 0 19 1.7 27.8 4.9-18.5-38.6-58.1-65.4-104.3-65.4-63.5 0-115 51.5-115 115 0 6.1.5 12.1 1.4 17.9l-19.1-30.6c-7.6-12.2-11.6-26.3-11.6-40.7 0-25 11.5-47.3 29.6-62.6-67.6 15.1-118.9 75.3-118.9 147.3 0 83.9 68.1 152 152 152h.9c-3.1-8.8-4.9-18.1-4.9-27.8 0-44.1 35.9-80 80-80 12.8 0 25.1 3 36.3 8.3-2.1-7.2-3.3-14.8-3.3-22.7 0-44.1 35.9-80 80-80z'/%3E%3C/svg%3E" alt="Logo" className="w-full h-full object-cover rounded-full" />
               </div>
               <h2 className="text-3xl font-bold font-amiri mb-2">فَذَكِّر</h2>
               <p className="text-sm opacity-50 mb-6">إصدار 1.0.9</p>
               
               <div className={`rounded-xl p-4 mb-4 border ${isDarkMode ? 'bg-slate-700 border-slate-600' : 'bg-slate-50 border-slate-100'}`}>
                  <p className="font-amiri font-bold text-lg leading-loose mb-2 text-emerald-600">
                    اللَّهُمَّ اغْفِرْ لِوَالِدَيَّ وَارْحَمْهُمَا، كَمَا رَبَّيَانِي صَغِيرًا، وَاغْفِرْ لِأَمْوَاتِنَا وَأَمْوَاتِ الْمُسْلِمِينَ
                  </p>
               </div>
               
               <div className="text-xs opacity-70 mb-6 font-mono leading-relaxed">
                 <p className="font-bold">حقوق النشر - احمد عبد الفتاح</p>
                 <p>abdelfttah71@gmail.com</p>
               </div>

               <div className="flex flex-col gap-2 justify-center mt-4">
                 <button 
                   onClick={handleLogout}
                   className="px-6 py-3 bg-red-50 text-red-600 rounded-xl font-bold text-xs border border-red-100 hover:bg-red-100"
                 >
                   تسجيل خروج
                 </button>

                 <button 
                    onClick={handleResetData}
                    className="px-6 py-3 bg-red-600 text-white rounded-xl font-bold text-xs hover:bg-red-700"
                 >
                    حذف البيانات وإعادة ضبط
                 </button>
                 <button onClick={() => setShowInfoModal(false)} className="px-8 py-3 bg-slate-800 text-white rounded-xl font-bold text-xs shadow-lg">إغلاق</button>
               </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
