import { auth, db } from '../firebaseConfig';
import { onAuthStateChanged, signInAnonymously, signOut, updateProfile } from 'firebase/auth';
import {
  collection, deleteDoc, doc, getDocFromServer, getDocs, onSnapshot, query,
  runTransaction, serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { ActivityLog, FamilyTask, Group, LocationPoint, TaskCompletion, User } from '../types';

export const FIREBASE_REQUIRED = 'ربط الأجهزة يحتاج إلى تفعيل Firebase لهذا التطبيق.';
const sessionKey = 'fathakkir_session_user';

function database() {
  if (!db) throw new Error(FIREBASE_REQUIRED);
  return db;
}

export function observeAuthState(callback: (user: User | null) => void) {
  if (auth) {
    return onAuthStateChanged(auth, account => {
      callback(account?.displayName ? {
        id: account.uid,
        name: account.displayName,
        isAdmin: false,
        isGuest: account.isAnonymous,
        privacySettings: { showDetails: false, shareLocation: false },
      } : null);
    });
  }
  let user: User | null = null;
  try {
    const stored = JSON.parse(localStorage.getItem(sessionKey) || 'null');
    if (stored?.uid && stored.displayName) {
      user = {
        id: stored.uid, name: stored.displayName, isAdmin: false, isGuest: true,
        privacySettings: { showDetails: false, shareLocation: false },
      };
    }
  } catch {
    localStorage.removeItem(sessionKey);
  }
  callback(user);
  return () => {};
}

export async function loginGuestUser(name: string): Promise<User> {
  const account = auth ? (auth.currentUser || (await signInAnonymously(auth)).user) : null;
  const user: User = {
    id: account?.uid || `guest_${crypto.randomUUID()}`,
    name: name.trim(),
    isAdmin: false,
    isGuest: account?.isAnonymous ?? true,
    privacySettings: { showDetails: false, shareLocation: false },
  };
  if (account) {
    await setDoc(doc(database(), 'users', user.id), user, { merge: true });
    await updateProfile(account, { displayName: user.name });
  } else {
    localStorage.setItem(sessionKey, JSON.stringify({ uid: user.id, displayName: user.name }));
  }
  return user;
}

export async function logoutUser() {
  localStorage.removeItem(sessionKey);
  if (auth) await signOut(auth);
}

export const isInviteCode = (code: string) => /^[0-9A-F]{32}$/.test(code);
const newInviteCode = () => crypto.randomUUID().replaceAll('-', '').toUpperCase();
const membershipData = (groupId: string, user: User, isAdmin: boolean, inviteCode = '') => ({
  groupId, userId: user.id, name: user.name, isAdmin, inviteCode, joinedAt: Date.now(),
});

export async function createGroupInFirestore(name: string, creator: User): Promise<Group> {
  const firestore = database();
  const ref = doc(collection(firestore, 'groups'));
  const inviteCode = newInviteCode();
  const group: Group = { id: ref.id, name, timezone: 'Asia/Muscat', adminId: creator.id, inviteCode };
  const batch = writeBatch(firestore);
  batch.set(ref, group);
  batch.set(doc(firestore, 'group_members', `${group.id}_${creator.id}`), membershipData(group.id, creator, true));
  batch.set(doc(firestore, 'invites', inviteCode), { groupId: group.id, groupName: group.name });
  await batch.commit();
  return group;
}

export async function readInvite(code: string) {
  if (!isInviteCode(code)) return null;
  const firestore = database();
  const invite = await getDocFromServer(doc(firestore, 'invites', code));
  return invite.exists() ? invite.data() as { groupId: string; groupName: string } : null;
}

export async function joinGroupInFirestore(code: string, user: User): Promise<Group | null> {
  const invite = await readInvite(code);
  if (!invite) return null;
  const firestore = database();
  const ref = doc(firestore, 'group_members', `${invite.groupId}_${user.id}`);
  await runTransaction(firestore, async transaction => {
    if (!(await transaction.get(ref)).exists()) {
      transaction.set(ref, membershipData(invite.groupId, user, false, code));
    }
  });
  const group = await getDocFromServer(doc(firestore, 'groups', invite.groupId));
  return group.exists() ? { ...group.data(), id: group.id } as Group : null;
}

export async function updateGroupCode(groupId: string) {
  const firestore = database();
  const ref = doc(firestore, 'groups', groupId);
  return runTransaction(firestore, async transaction => {
    const group = (await transaction.get(ref)).data() as Group;
    const code = newInviteCode();
    transaction.update(ref, { inviteCode: code });
    transaction.set(doc(firestore, 'invites', code), { groupId, groupName: group.name });
    if (group.inviteCode && isInviteCode(group.inviteCode)) {
      transaction.delete(doc(firestore, 'invites', group.inviteCode));
    }
    return code;
  });
}

export async function getUserGroups(userId: string): Promise<Group[]> {
  if (!db) return [];
  const firestore = db;
  const membership = await getDocs(query(collection(firestore, 'group_members'), where('userId', '==', userId)));
  const ids = [...new Set(membership.docs.map(member => member.data().groupId as string))];
  const groups = await Promise.all(ids.map(id => getDocFromServer(doc(firestore, 'groups', id))));
  return groups.filter(group => group.exists()).map(group => ({ ...group.data(), id: group.id }) as Group);
}

export function leaveGroupInFirestore(uid: string, groupId: string) {
  return deleteDoc(doc(database(), 'group_members', `${groupId}_${uid}`));
}

type SubscriptionError = (error: Error) => void;

export function subscribeToMembers(groupId: string, callback: (items: User[]) => void, onError: SubscriptionError) {
  const firestore = database();
  return onSnapshot(query(collection(firestore, 'group_members'), where('groupId', '==', groupId)), snapshot => {
    callback(snapshot.docs.map(row => ({
      id: row.data().userId, name: row.data().name, isAdmin: row.data().isAdmin,
      privacySettings: { showDetails: false, shareLocation: false },
    })));
  }, onError);
}

export function subscribeToLogs(groupId: string, callback: (items: ActivityLog[]) => void, onError: SubscriptionError) {
  const firestore = database();
  return onSnapshot(query(collection(firestore, 'activity_logs'), where('groupId', '==', groupId)), snapshot => {
    const logs = snapshot.docs.map(row => ({ ...row.data(), id: row.id }) as ActivityLog);
    callback(logs.sort((a, b) => b.timestamp - a.timestamp).slice(0, 50));
  }, onError);
}

export function logActivityToFirestore(groupId: string, log: ActivityLog) {
  const { details, ...shared } = log;
  return setDoc(doc(database(), 'activity_logs', log.id), {
    ...shared, category: shared.category ?? null, groupId,
  });
}

export function subscribeToLocations(groupId: string, callback: (items: LocationPoint[]) => void, onError: SubscriptionError) {
  const firestore = database();
  return onSnapshot(query(collection(firestore, 'locations'), where('groupId', '==', groupId)), snapshot => {
    callback(snapshot.docs.map(row => row.data() as LocationPoint));
  }, onError);
}

export function updateLocationInFirestore(groupId: string, point: LocationPoint) {
  return setDoc(doc(database(), 'locations', `${groupId}_${point.userId}`), { ...point, groupId });
}

export function subscribeToTasks(groupId: string, callback: (items: FamilyTask[]) => void, onError: SubscriptionError) {
  return onSnapshot(collection(database(), 'groups', groupId, 'tasks'), snapshot => {
    const tasks = snapshot.docs.map(row => ({ ...row.data(), id: row.id }) as FamilyTask);
    callback(tasks.sort((a, b) => b.createdAt - a.createdAt));
  }, onError);
}

export function subscribeToTaskCompletions(groupId: string, callback: (items: TaskCompletion[]) => void, onError: SubscriptionError) {
  return onSnapshot(collection(database(), 'groups', groupId, 'task_completions'), snapshot => {
    callback(snapshot.docs.map(row => row.data() as TaskCompletion));
  }, onError);
}

export async function addFamilyTask(groupId: string, task: Pick<FamilyTask, 'title' | 'category'>) {
  const ref = doc(collection(database(), 'groups', groupId, 'tasks'));
  await setDoc(ref, { ...task, createdAt: Date.now() });
}

export async function setTaskCompletion(groupId: string, taskId: string, userId: string, completed: boolean) {
  const ref = doc(database(), 'groups', groupId, 'task_completions', `${taskId}_${userId}`);
  if (completed) {
    await setDoc(ref, { taskId, userId, completedAt: serverTimestamp() });
  } else {
    await deleteDoc(ref);
  }
}
