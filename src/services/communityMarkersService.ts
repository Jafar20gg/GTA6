import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  CommunityMarkerCategory,
  CommunityMarkerRecord,
  VoteChoice,
} from '../types/multigame';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function toMillis(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function sanitizeIdPart(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32);
}

export function subscribeToMapMarkers(
  gameId: string,
  mapId: string,
  onUpdate: (markers: CommunityMarkerRecord[]) => void,
  onError?: (err: Error) => void,
): () => void {
  const path = 'community_markers';
  const q = query(
    collection(db, path),
    where('gameId', '==', gameId),
    where('mapId', '==', mapId),
    limit(200),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CommunityMarkerRecord[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: docSnap.id,
          gameId: String(d.gameId || gameId),
          mapId: String(d.mapId || mapId),
          title: String(d.title || ''),
          description: String(d.description || ''),
          category: (d.category as CommunityMarkerCategory) || 'secret',
          x: Number(d.x) || 0,
          z: Number(d.z) || 0,
          authorUid: String(d.authorUid || ''),
          authorName: String(d.authorName || 'Explorer'),
          confirmCount: Number(d.confirmCount) || 0,
          rejectCount: Number(d.rejectCount) || 0,
          createdAtMs: toMillis(d.createdAt),
          updatedAtMs: toMillis(d.updatedAt),
        });
      });
      items.sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    },
  );
}

export interface CreateCommunityMarkerInput {
  gameId: string;
  mapId: string;
  title: string;
  description: string;
  category: CommunityMarkerCategory;
  x: number;
  z: number;
}

export async function createCommunityMarker(
  input: CreateCommunityMarkerInput,
  user: User,
): Promise<string> {
  const markerId = `mk_${sanitizeIdPart(input.gameId)}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `community_markers/${markerId}`;
  const cleanTitle = input.title.trim().slice(0, 100);
  const cleanDesc = input.description.trim().slice(0, 600);
  const cleanAuthor = (user.displayName || 'Explorer').trim().slice(0, 80) || 'Explorer';
  const clampedX = Math.round(Math.max(0, Math.min(10000, input.x)) * 100) / 100;
  const clampedZ = Math.round(Math.max(0, Math.min(10000, input.z)) * 100) / 100;

  try {
    await setDoc(doc(db, 'community_markers', markerId), {
      gameId: input.gameId,
      mapId: input.mapId,
      title: cleanTitle,
      description: cleanDesc,
      category: input.category,
      x: clampedX,
      z: clampedZ,
      authorUid: user.uid,
      authorName: cleanAuthor,
      confirmCount: 0,
      rejectCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return markerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function importCommunityMarkersBatch(
  gameId: string,
  mapId: string,
  items: Array<{
    title: string;
    description: string;
    category: CommunityMarkerCategory;
    x: number;
    z: number;
  }>,
  user: User,
): Promise<number> {
  const cleanAuthor = (user.displayName || 'Explorer').trim().slice(0, 80) || 'Explorer';
  const path = `community_markers`;
  try {
    const batch = writeBatch(db);
    items.slice(0, 150).forEach((item, index) => {
      const markerId = `mk_${sanitizeIdPart(gameId)}_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`;
      batch.set(doc(db, 'community_markers', markerId), {
        gameId,
        mapId,
        title: item.title.trim().slice(0, 100),
        description: item.description.trim().slice(0, 600),
        category: item.category,
        x: Math.round(Math.max(0, Math.min(10000, item.x)) * 100) / 100,
        z: Math.round(Math.max(0, Math.min(10000, item.z)) * 100) / 100,
        authorUid: user.uid,
        authorName: cleanAuthor,
        confirmCount: 0,
        rejectCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    return Math.min(150, items.length);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getUserVoteForMarker(
  markerId: string,
  userId: string,
): Promise<VoteChoice | null> {
  const path = `community_markers/${markerId}/votes/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'community_markers', markerId, 'votes', userId));
    if (!snap.exists()) return null;
    const vote = snap.data()?.vote;
    return vote === 'confirm' || vote === 'reject' ? vote : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function castOrToggleVote(
  marker: CommunityMarkerRecord,
  userId: string,
  choice: VoteChoice,
): Promise<VoteChoice | null> {
  const path = `community_markers/${marker.id}/votes/${userId}`;
  const markerRef = doc(db, 'community_markers', marker.id);
  const voteRef = doc(db, 'community_markers', marker.id, 'votes', userId);

  try {
    return await runTransaction(db, async (tx) => {
      const markerSnap = await tx.get(markerRef);
      if (!markerSnap.exists()) {
        throw new Error('Marker no longer exists');
      }
      const voteSnap = await tx.get(voteRef);
      const markerData = markerSnap.data();
      let confirmCount = Number(markerData.confirmCount) || 0;
      let rejectCount = Number(markerData.rejectCount) || 0;

      const currentVote = voteSnap.exists() ? (voteSnap.data()?.vote as VoteChoice | undefined) : undefined;
      let nextVote: VoteChoice | null = choice;

      if (!currentVote) {
        if (choice === 'confirm') confirmCount += 1;
        else rejectCount += 1;
        tx.set(voteRef, {
          userId,
          markerId: marker.id,
          gameId: marker.gameId,
          mapId: marker.mapId,
          vote: choice,
          updatedAt: serverTimestamp(),
        });
      } else if (currentVote === choice) {
        nextVote = null;
        if (currentVote === 'confirm') confirmCount = Math.max(0, confirmCount - 1);
        else rejectCount = Math.max(0, rejectCount - 1);
        tx.delete(voteRef);
      } else {
        if (choice === 'confirm') {
          confirmCount += 1;
          rejectCount = Math.max(0, rejectCount - 1);
        } else {
          rejectCount += 1;
          confirmCount = Math.max(0, confirmCount - 1);
        }
        tx.update(voteRef, {
          vote: choice,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(markerRef, {
        confirmCount,
        rejectCount,
        updatedAt: serverTimestamp(),
      });

      return nextVote;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteOwnCommunityMarker(markerId: string): Promise<void> {
  const path = `community_markers/${markerId}`;
  try {
    await deleteDoc(doc(db, 'community_markers', markerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
