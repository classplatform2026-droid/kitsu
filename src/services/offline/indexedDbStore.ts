import type {
  AppSettings,
  CharacterPreferences,
  ChatMessage,
  Conversation,
  MemoryItem,
} from '../../types/kitsu';

const DB_NAME = 'kitsu_pwa_db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_MESSAGES = 'messages';
const STORE_QUEUE = 'syncQueue';

export interface CachedWorkspaceSnapshot {
  settings: AppSettings | null;
  characterPrefs: CharacterPreferences | null;
  conversations: Conversation[];
  memories: MemoryItem[];
  lastSyncedAt: string | null;
}

export interface OfflineMutation {
  id?: number;
  type:
    | 'settings'
    | 'characterPrefs'
    | 'memoryCreate'
    | 'memoryUpdate'
    | 'memoryDelete'
    | 'memoryPermission';
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface PortableSyncBundle {
  version: 1;
  exportedAt: string;
  settings: AppSettings | null;
  characterPrefs: CharacterPreferences | null;
  conversations: Conversation[];
  messagesByConversation: Record<string, ChatMessage[]>;
  memories: MemoryItem[];
}

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          db.createObjectStore(STORE_MESSAGES, { keyPath: 'conversationId' });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: 'id', autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function putKv<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put({ key, value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getKv<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => {
        const row = req.result as { key: string; value: T } | undefined;
        resolve(row ? row.value : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheWorkspaceSnapshot(snapshot: {
  settings?: AppSettings;
  characterPrefs?: CharacterPreferences;
  conversations?: Conversation[];
  memories?: MemoryItem[];
}): Promise<void> {
  const ops: Array<Promise<void>> = [];
  if (snapshot.settings) ops.push(putKv('settings', snapshot.settings));
  if (snapshot.characterPrefs) ops.push(putKv('characterPrefs', snapshot.characterPrefs));
  if (snapshot.conversations) ops.push(putKv('conversations', snapshot.conversations));
  if (snapshot.memories) ops.push(putKv('memories', snapshot.memories));
  ops.push(putKv('lastSyncedAt', new Date().toISOString()));
  await Promise.all(ops);
}

export async function getCachedWorkspaceSnapshot(): Promise<CachedWorkspaceSnapshot> {
  const [settings, characterPrefs, conversations, memories, lastSyncedAt] = await Promise.all([
    getKv<AppSettings>('settings'),
    getKv<CharacterPreferences>('characterPrefs'),
    getKv<Conversation[]>('conversations'),
    getKv<MemoryItem[]>('memories'),
    getKv<string>('lastSyncedAt'),
  ]);
  return {
    settings,
    characterPrefs,
    conversations: Array.isArray(conversations) ? conversations : [],
    memories: Array.isArray(memories) ? memories : [],
    lastSyncedAt,
  };
}

export async function cacheConversationMessages(
  conversationId: string,
  messages: ChatMessage[]
): Promise<void> {
  const db = await openDb();
  if (!db || !conversationId) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readwrite');
      tx.objectStore(STORE_MESSAGES).put({
        conversationId,
        messages,
        updatedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCachedConversationMessages(
  conversationId: string
): Promise<ChatMessage[]> {
  const db = await openDb();
  if (!db || !conversationId) return [];
  return new Promise<ChatMessage[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const req = tx.objectStore(STORE_MESSAGES).get(conversationId);
      req.onsuccess = () => {
        const row = req.result as { conversationId: string; messages: ChatMessage[] } | undefined;
        resolve(Array.isArray(row?.messages) ? row.messages : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getAllCachedMessagesMap(): Promise<Record<string, ChatMessage[]>> {
  const db = await openDb();
  if (!db) return {};
  return new Promise<Record<string, ChatMessage[]>>((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const req = tx.objectStore(STORE_MESSAGES).getAll();
      req.onsuccess = () => {
        const out: Record<string, ChatMessage[]> = {};
        const rows = (req.result as Array<{ conversationId: string; messages: ChatMessage[] }>) || [];
        for (const r of rows) {
          if (r?.conversationId && Array.isArray(r.messages)) {
            out[r.conversationId] = r.messages;
          }
        }
        resolve(out);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

export async function enqueueOfflineMutation(
  type: OfflineMutation['type'],
  payload: Record<string, unknown>
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).add({
        type,
        payload,
        createdAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function listOfflineMutations(): Promise<OfflineMutation[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise<OfflineMutation[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? (req.result as OfflineMutation[]) : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function clearOfflineMutation(id: number): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_QUEUE, 'readwrite');
      tx.objectStore(STORE_QUEUE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function exportPortableBundle(): Promise<PortableSyncBundle> {
  const [snapshot, messagesByConversation] = await Promise.all([
    getCachedWorkspaceSnapshot(),
    getAllCachedMessagesMap(),
  ]);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: snapshot.settings,
    characterPrefs: snapshot.characterPrefs,
    conversations: snapshot.conversations,
    messagesByConversation,
    memories: snapshot.memories,
  };
}
