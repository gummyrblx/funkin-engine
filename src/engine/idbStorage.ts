import { CharacterConfig, CustomNoteTypeConfig, ModAsset, ModNoteStyleOption, NormalizedChart, SongEntry, StageConfig } from './types';
import {
  classifyNoteKind,
  HURT_NOTE_KEYWORD_RE,
  INSTAKILL_NOTE_KEYWORD_RE,
  NON_DEFAULT_NOTE_SHEET_RE,
  WARNING_NOTE_KEYWORD_RE,
} from './parsers';
import { isLikelyEventGraphicSheet, isSplashCustomNoteSheet } from './sparrow';

const DB_NAME = 'fnf_studio_db_v1';
const DB_VERSION = 1;
const STORE_WORKSPACE = 'workspace';
const STORE_BLOBS = 'blobs';
const WORKSPACE_KEY = 'main';
const IDB_BLOB_PREFIX = 'idb-blob://';

const FONT_DB_NAME = 'fnf_custom_font_db_v1';
const FONT_DB_VERSION = 1;
const STORE_FONTS = 'fonts';
const ACTIVE_FONT_KEY = 'active';
const FONT_LS_FALLBACK_KEY = 'fnf_studio_custom_font_v1';

export interface PersistedCustomFont {
  fontFamily: string;
  fileName: string;
  mimeType: string;
  data: ArrayBuffer;
  savedAt: number;
}

function inferMimeType(name: string, fallbackType?: string): string {
  if (fallbackType) return fallbackType;
  const lower = (name || '').toLowerCase();
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  return 'audio/ogg';
}

function openFontDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(FONT_DB_NAME, FONT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_FONTS)) {
          db.createObjectStore(STORE_FONTS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function saveActiveCustomFontToIDB(font: PersistedCustomFont): Promise<boolean> {
  // Request persistent storage so the browser won't evict the user's font under storage pressure
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      void navigator.storage.persist().catch(() => {});
    }
  } catch {}

  const cleanData = font.data.slice(0);
  const record: PersistedCustomFont = {
    fontFamily: font.fontFamily,
    fileName: font.fileName,
    mimeType: inferMimeType(font.fileName, font.mimeType),
    data: cleanData,
    savedAt: font.savedAt || Date.now(),
  };

  let savedToIdb = false;
  const db = await openFontDB();
  if (db) {
    savedToIdb = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction([STORE_FONTS], 'readwrite');
        tx.objectStore(STORE_FONTS).put(record, ACTIVE_FONT_KEY);
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          resolve(false);
        };
        tx.onabort = () => {
          db.close();
          resolve(false);
        };
      } catch {
        db.close();
        resolve(false);
      }
    });
  }

  // Fallback to localStorage only if IDB failed and the font is small enough (<= 1.5 MB)
  try {
    if (savedToIdb) {
      localStorage.removeItem(FONT_LS_FALLBACK_KEY);
    } else if (cleanData.byteLength <= 1_500_000) {
      localStorage.setItem(
        FONT_LS_FALLBACK_KEY,
        JSON.stringify({
          fontFamily: record.fontFamily,
          fileName: record.fileName,
          mimeType: record.mimeType,
          dataB64: arrayBufferToBase64(cleanData),
          savedAt: record.savedAt,
        })
      );
      return true;
    }
  } catch {}

  return savedToIdb;
}

export async function loadActiveCustomFontFromIDB(): Promise<PersistedCustomFont | null> {
  const db = await openFontDB();
  if (db) {
    const idbFont = await new Promise<PersistedCustomFont | null>((resolve) => {
      try {
        const tx = db.transaction([STORE_FONTS], 'readonly');
        const req = tx.objectStore(STORE_FONTS).get(ACTIVE_FONT_KEY);
        tx.oncomplete = () => {
          db.close();
          const val = req.result as Partial<PersistedCustomFont> | undefined;
          if (val?.data && val.fileName && val.fontFamily) {
            resolve({
              fontFamily: String(val.fontFamily),
              fileName: String(val.fileName),
              mimeType: inferMimeType(String(val.fileName), val.mimeType),
              data: val.data instanceof ArrayBuffer ? val.data.slice(0) : (val.data as ArrayBuffer),
              savedAt: Number(val.savedAt || Date.now()),
            });
          } else {
            resolve(null);
          }
        };
        tx.onerror = () => {
          db.close();
          resolve(null);
        };
      } catch {
        db.close();
        resolve(null);
      }
    });
    if (idbFont) return idbFont;
  }

  try {
    const raw = localStorage.getItem(FONT_LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      fontFamily?: string;
      fileName?: string;
      mimeType?: string;
      dataB64?: string;
      savedAt?: number;
    };
    if (!parsed.dataB64 || !parsed.fileName || !parsed.fontFamily) return null;
    return {
      fontFamily: parsed.fontFamily,
      fileName: parsed.fileName,
      mimeType: inferMimeType(parsed.fileName, parsed.mimeType),
      data: base64ToArrayBuffer(parsed.dataB64),
      savedAt: Number(parsed.savedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export async function clearActiveCustomFontFromIDB(): Promise<void> {
  try {
    localStorage.removeItem(FONT_LS_FALLBACK_KEY);
  } catch {}
  const db = await openFontDB();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction([STORE_FONTS], 'readwrite');
      tx.objectStore(STORE_FONTS).delete(ACTIVE_FONT_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export interface WorkspacePersistedState {
  importedMods: SongEntry[];
  customSongs: SongEntry[];
  customCharacters: CharacterConfig[];
  customStages: StageConfig[];
  customNoteTypes?: CustomNoteTypeConfig[];
  assets?: ModAsset[];
  customFont?: { name: string; file: File | null } | null;
  savedAt: number;
}

interface StoredFileRef {
  blobKey?: string;
  blob?: Blob;
  name: string;
  type: string;
}

// Track blob:<url> / File / Blob <-> stable IDB blob keys in memory so saves are fast and deduplicated
const urlToBlobKey = new Map<string, string>();
const urlToBlobCache = new Map<string, Blob>();
const fileToBlobKey = new WeakMap<Blob, string>();
const persistedBlobKeys = new Set<string>();

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_WORKSPACE)) {
          db.createObjectStore(STORE_WORKSPACE);
        }
        if (!db.objectStoreNames.contains(STORE_BLOBS)) {
          db.createObjectStore(STORE_BLOBS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function makeBlobKey(): string {
  return `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function resolveUrlForSave(
  url: string | undefined,
  pendingBlobs: Map<string, Blob>
): Promise<string | undefined> {
  if (!url) return url;
  if (url.startsWith(IDB_BLOB_PREFIX)) return url;
  if (!url.startsWith('blob:')) return url;

  let key = urlToBlobKey.get(url);
  if (key && persistedBlobKeys.has(key)) {
    return `${IDB_BLOB_PREFIX}${key}`;
  }

  try {
    let blob = urlToBlobCache.get(url);
    if (!blob) {
      const res = await fetch(url);
      blob = await res.blob();
      urlToBlobCache.set(url, blob);
    }
    if (!key) key = makeBlobKey();
    urlToBlobKey.set(url, key);
    if (!persistedBlobKeys.has(key)) {
      pendingBlobs.set(key, blob);
    }
    return `${IDB_BLOB_PREFIX}${key}`;
  } catch {
    return undefined;
  }
}

async function serializeAudioFileRef(
  file: File | null | undefined,
  pendingBlobs: Map<string, Blob>
): Promise<StoredFileRef | null> {
  if (!file || !(file instanceof Blob)) return null;

  const name = file.name || 'audio.ogg';
  const type = inferMimeType(name, file.type);
  let key = fileToBlobKey.get(file);

  if (key && persistedBlobKeys.has(key)) {
    return { blobKey: key, name, type };
  }

  try {
    // Materialize a clean in-memory Blob copy so dragged/picked File handles never become unreadable later
    const buf = await file.arrayBuffer();
    const durableBlob = new Blob([buf], { type });
    if (!key) key = makeBlobKey();
    fileToBlobKey.set(file, key);
    if (!persistedBlobKeys.has(key)) {
      pendingBlobs.set(key, durableBlob);
    }
    return { blobKey: key, name, type };
  } catch {
    return null;
  }
}

function deserializeAudioFileRef(
  raw: unknown,
  blobMap: Map<string, Blob>
): File | null {
  if (!raw) return null;
  if (raw instanceof File) return raw;
  if (raw instanceof Blob) return new File([raw], 'audio.ogg', { type: raw.type || 'audio/ogg' });

  const meta = raw as Partial<StoredFileRef>;
  const name = meta.name || 'audio.ogg';
  const type = inferMimeType(name, meta.type);

  if (meta.blobKey) {
    const storedBlob = blobMap.get(meta.blobKey);
    if (storedBlob) {
      persistedBlobKeys.add(meta.blobKey);
      try {
        const f = new File([storedBlob], name, { type: type || storedBlob.type || 'audio/ogg' });
        fileToBlobKey.set(f, meta.blobKey);
        return f;
      } catch {
        fileToBlobKey.set(storedBlob, meta.blobKey);
        return storedBlob as unknown as File;
      }
    }
  }

  if (meta.blob instanceof Blob) {
    try {
      return new File([meta.blob], name, { type: type || meta.blob.type || 'audio/ogg' });
    } catch {
      return meta.blob as unknown as File;
    }
  }

  return null;
}

async function dehydrateSong(
  song: SongEntry,
  pendingBlobs: Map<string, Blob>
): Promise<Record<string, unknown>> {
  const packIconUrl = await resolveUrlForSave(song.packIconUrl, pendingBlobs);

  let noteSheet = song.noteSheet ?? null;
  if (noteSheet?.imageUrl) {
    const img = await resolveUrlForSave(noteSheet.imageUrl, pendingBlobs);
    noteSheet = img ? { ...noteSheet, imageUrl: img } : null;
  }

  let hurtNoteSheet = song.hurtNoteSheet ?? null;
  if (hurtNoteSheet?.imageUrl) {
    const img = await resolveUrlForSave(hurtNoteSheet.imageUrl, pendingBlobs);
    hurtNoteSheet = img ? { ...hurtNoteSheet, imageUrl: img } : null;
  }

  let instakillNoteSheet = song.instakillNoteSheet ?? null;
  if (instakillNoteSheet?.imageUrl) {
    const img = await resolveUrlForSave(instakillNoteSheet.imageUrl, pendingBlobs);
    instakillNoteSheet = img ? { ...instakillNoteSheet, imageUrl: img } : null;
  }

  let noteSplashSheet = song.noteSplashSheet ?? null;
  if (noteSplashSheet?.imageUrl) {
    const img = await resolveUrlForSave(noteSplashSheet.imageUrl, pendingBlobs);
    noteSplashSheet = img ? { ...noteSplashSheet, imageUrl: img } : null;
  }

  let healthBar = song.healthBar ?? null;
  if (healthBar?.imageUrl) {
    const img = await resolveUrlForSave(healthBar.imageUrl, pendingBlobs);
    const ov = healthBar.overlayUrl
      ? await resolveUrlForSave(healthBar.overlayUrl, pendingBlobs)
      : undefined;
    healthBar = img ? { ...healthBar, imageUrl: img, overlayUrl: ov } : null;
  }

  let availableNoteStyles = song.availableNoteStyles;
  if (Array.isArray(availableNoteStyles) && availableNoteStyles.length > 0) {
    const savedStyles = await Promise.all(
      availableNoteStyles.map(async (st) => {
        if (!st?.sheet?.imageUrl) return null;
        const img = await resolveUrlForSave(st.sheet.imageUrl, pendingBlobs);
        return img ? { ...st, sheet: { ...st.sheet, imageUrl: img } } : null;
      })
    );
    availableNoteStyles = savedStyles.filter((x): x is NonNullable<typeof x> => Boolean(x));
  }

  const [instFileRef, voicesFileRef, voicesOppFileRef] = await Promise.all([
    serializeAudioFileRef(song.instFile, pendingBlobs),
    serializeAudioFileRef(song.voicesFile, pendingBlobs),
    serializeAudioFileRef(song.voicesOpponentFile, pendingBlobs),
  ]);

  const punchEventArtUrl = song.punchEventArtUrl
    ? await resolveUrlForSave(song.punchEventArtUrl, pendingBlobs)
    : undefined;

  return {
    ...song,
    packIconUrl,
    noteSheet,
    hurtNoteSheet,
    instakillNoteSheet,
    noteSplashSheet,
    healthBar,
    punchEventArtUrl,
    availableNoteStyles,
    instBuffer: null,
    voicesBuffer: null,
    voicesOpponentBuffer: null,
    instFile: instFileRef,
    voicesFile: voicesFileRef,
    voicesOpponentFile: voicesOppFileRef,
  };
}

async function dehydrateCharacter(
  char: CharacterConfig,
  pendingBlobs: Map<string, Blob>
): Promise<CharacterConfig> {
  const [imageUrl, sparrowUrl, iconUrl] = await Promise.all([
    resolveUrlForSave(char.imageUrl, pendingBlobs),
    resolveUrlForSave(char.sparrowUrl, pendingBlobs),
    resolveUrlForSave(char.iconUrl, pendingBlobs),
  ]);
  return {
    ...char,
    imageUrl,
    sparrowUrl,
    iconUrl,
  };
}

async function dehydrateStage(
  stage: StageConfig,
  pendingBlobs: Map<string, Blob>
): Promise<StageConfig> {
  const layers = await Promise.all(
    stage.layers.map(async (layer) => {
      if (!layer.imageUrl) return layer;
      const imageUrl = await resolveUrlForSave(layer.imageUrl, pendingBlobs);
      return { ...layer, imageUrl };
    })
  );
  return { ...stage, layers };
}

async function dehydrateNoteType(
  nt: CustomNoteTypeConfig,
  pendingBlobs: Map<string, Blob>
): Promise<CustomNoteTypeConfig> {
  const imageUrl = nt.imageUrl ? await resolveUrlForSave(nt.imageUrl, pendingBlobs) : nt.imageUrl;
  let noteSheet = nt.noteSheet;
  if (noteSheet?.imageUrl) {
    const sheetImg = await resolveUrlForSave(noteSheet.imageUrl, pendingBlobs);
    noteSheet = sheetImg ? { ...noteSheet, imageUrl: sheetImg } : null;
  }
  return { ...nt, imageUrl, noteSheet };
}

async function dehydrateAsset(
  asset: ModAsset,
  pendingBlobs: Map<string, Blob>
): Promise<Record<string, unknown>> {
  const url = await resolveUrlForSave(asset.url, pendingBlobs);
  const fileRef = await serializeAudioFileRef(asset.file, pendingBlobs);
  return {
    id: asset.id,
    name: asset.name,
    path: asset.path,
    kind: asset.kind,
    size: asset.size,
    width: asset.width,
    height: asset.height,
    url,
    file: fileRef,
  };
}

function rehydrateUrl(
  rawUrl: string | undefined,
  blobMap: Map<string, Blob>,
  keyToObjectUrl: Map<string, string>,
  referencedKeys: Set<string>
): string | undefined {
  if (!rawUrl) return rawUrl;
  if (!rawUrl.startsWith(IDB_BLOB_PREFIX)) return rawUrl;
  const key = rawUrl.slice(IDB_BLOB_PREFIX.length);
  referencedKeys.add(key);

  const cached = keyToObjectUrl.get(key);
  if (cached) return cached;

  const blob = blobMap.get(key);
  if (!blob) return undefined;
  const objUrl = URL.createObjectURL(blob);
  keyToObjectUrl.set(key, objUrl);
  urlToBlobKey.set(objUrl, key);
  persistedBlobKeys.add(key);
  return objUrl;
}

let writeInFlight: Promise<void> | null = null;
let queuedWriteState: Omit<WorkspacePersistedState, 'savedAt'> | null = null;
let queuedResolvers: Array<(v: number | null) => void> = [];

async function executeSaveWorkspaceStateToIDB(
  state: Omit<WorkspacePersistedState, 'savedAt'>
): Promise<number | null> {
  const db = await openDB();
  if (!db) return null;

  const pendingBlobs = new Map<string, Blob>();
  const [importedMods, customSongs, customCharacters, customStages, customNoteTypes, assets, customFontFileRef] =
    await Promise.all([
      Promise.all(state.importedMods.map((s) => dehydrateSong(s, pendingBlobs))),
      Promise.all(state.customSongs.map((s) => dehydrateSong(s, pendingBlobs))),
      Promise.all(state.customCharacters.map((c) => dehydrateCharacter(c, pendingBlobs))),
      Promise.all(state.customStages.map((st) => dehydrateStage(st, pendingBlobs))),
      Promise.all((state.customNoteTypes || []).map((nt) => dehydrateNoteType(nt, pendingBlobs))),
      Promise.all((state.assets || []).map((a) => dehydrateAsset(a, pendingBlobs))),
      state.customFont?.file
        ? serializeAudioFileRef(state.customFont.file, pendingBlobs)
        : Promise.resolve(null),
    ]);

  const savedAt = Date.now();
  const payload = {
    importedMods,
    customSongs,
    customCharacters,
    customStages,
    customNoteTypes,
    assets,
    customFont:
      state.customFont?.name && customFontFileRef
        ? { name: state.customFont.name, file: customFontFileRef }
        : null,
    savedAt,
  };

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_BLOBS, STORE_WORKSPACE], 'readwrite');
      const blobStore = tx.objectStore(STORE_BLOBS);
      pendingBlobs.forEach((blob, key) => {
        blobStore.put(blob, key);
      });
      const wsStore = tx.objectStore(STORE_WORKSPACE);
      wsStore.put(payload, WORKSPACE_KEY);

      tx.oncomplete = () => {
        pendingBlobs.forEach((_, key) => persistedBlobKeys.add(key));
        db.close();
        resolve(savedAt);
      };
      tx.onerror = () => {
        db.close();
        resolve(null);
      };
      tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export function saveWorkspaceStateToIDB(
  state: Omit<WorkspacePersistedState, 'savedAt'>
): Promise<number | null> {
  queuedWriteState = state;
  return new Promise((resolve) => {
    queuedResolvers.push(resolve);
    if (writeInFlight) return;

    const drain = async () => {
      while (queuedWriteState) {
        const nextState = queuedWriteState;
        const resolvers = queuedResolvers;
        queuedWriteState = null;
        queuedResolvers = [];
        const res = await executeSaveWorkspaceStateToIDB(nextState);
        resolvers.forEach((r) => r(res));
      }
      writeInFlight = null;
    };

    writeInFlight = drain();
  });
}

export async function loadWorkspaceStateFromIDB(): Promise<WorkspacePersistedState | null> {
  const db = await openDB();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_WORKSPACE, STORE_BLOBS], 'readonly');
      const wsReq = tx.objectStore(STORE_WORKSPACE).get(WORKSPACE_KEY);
      const blobMap = new Map<string, Blob>();
      const cursorReq = tx.objectStore(STORE_BLOBS).openCursor();

      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (cursor.value instanceof Blob) {
            blobMap.set(String(cursor.key), cursor.value);
          }
          cursor.continue();
        }
      };

      tx.oncomplete = () => {
        db.close();
        const raw = wsReq.result as Record<string, unknown> | undefined;
        if (!raw) {
          resolve(null);
          return;
        }

        const keyToObjectUrl = new Map<string, string>();
        const referencedKeys = new Set<string>();

        const extractedHurtStyles: ModNoteStyleOption[] = [];

        const isNormalStyleOption = (st: ModNoteStyleOption): boolean => {
          if (isSplashCustomNoteSheet(st.sheet)) return false;
          const nm = (st.name || '').trim().toLowerCase();
          const idLow = (st.id || '').toLowerCase();
          if (nm.startsWith('default') && !idLow.includes('splash')) return true;
          return !NON_DEFAULT_NOTE_SHEET_RE.test(nm) && !NON_DEFAULT_NOTE_SHEET_RE.test(idLow);
        };

        const hydrateSong = (sRaw: Record<string, unknown>): SongEntry => {
          const s = sRaw as unknown as SongEntry;
          let noteSheet = s.noteSheet?.imageUrl
            ? {
                ...s.noteSheet,
                imageUrl:
                  rehydrateUrl(s.noteSheet.imageUrl, blobMap, keyToObjectUrl, referencedKeys) || '',
              }
            : null;
          if (noteSheet && isSplashCustomNoteSheet(noteSheet)) {
            noteSheet = null;
          }
          let hurtNoteSheet = s.hurtNoteSheet?.imageUrl
            ? {
                ...s.hurtNoteSheet,
                imageUrl:
                  rehydrateUrl(s.hurtNoteSheet.imageUrl, blobMap, keyToObjectUrl, referencedKeys) || '',
              }
            : null;
          const instakillNoteSheet = s.instakillNoteSheet?.imageUrl
            ? {
                ...s.instakillNoteSheet,
                imageUrl:
                  rehydrateUrl(
                    s.instakillNoteSheet.imageUrl,
                    blobMap,
                    keyToObjectUrl,
                    referencedKeys
                  ) || '',
              }
            : null;
          const noteSplashSheet = s.noteSplashSheet?.imageUrl
            ? {
                ...s.noteSplashSheet,
                imageUrl:
                  rehydrateUrl(
                    s.noteSplashSheet.imageUrl,
                    blobMap,
                    keyToObjectUrl,
                    referencedKeys
                  ) || '',
              }
            : null;
          const healthBar = s.healthBar?.imageUrl
            ? {
                ...s.healthBar,
                imageUrl:
                  rehydrateUrl(
                    s.healthBar.imageUrl,
                    blobMap,
                    keyToObjectUrl,
                    referencedKeys
                  ) || '',
                overlayUrl: s.healthBar.overlayUrl
                  ? rehydrateUrl(
                      s.healthBar.overlayUrl,
                      blobMap,
                      keyToObjectUrl,
                      referencedKeys
                    )
                  : undefined,
              }
            : null;

          const allRehydratedStyles = Array.isArray(s.availableNoteStyles)
            ? s.availableNoteStyles
                .map((st) => {
                  if (!st?.sheet?.imageUrl) return null;
                  const img = rehydrateUrl(st.sheet.imageUrl, blobMap, keyToObjectUrl, referencedKeys);
                  return img ? { ...st, sheet: { ...st.sheet, imageUrl: img } } : null;
                })
                .filter((x): x is NonNullable<typeof x> => Boolean(x))
            : [];

          const normalStyles: ModNoteStyleOption[] = [];
          const removedIds = new Set<string>();
          for (const st of allRehydratedStyles) {
            if (isNormalStyleOption(st)) {
              normalStyles.push(st);
            } else {
              extractedHurtStyles.push(st);
              removedIds.add(st.id);
              const lowName = (st.name || st.id || '').toLowerCase();
              if (!hurtNoteSheet && HURT_NOTE_KEYWORD_RE.test(lowName)) {
                hurtNoteSheet = st.sheet;
              }
            }
          }

          let selectedNoteStyleId = s.selectedNoteStyleId;
          if (
            (selectedNoteStyleId && removedIds.has(selectedNoteStyleId)) ||
            (selectedNoteStyleId !== 'engine' && !noteSheet)
          ) {
            selectedNoteStyleId = normalStyles[0]?.id;
            noteSheet = normalStyles[0]?.sheet || null;
          }

          // Re-sanitize saved mod chart noteKind values on load (cleans old v2.8 false hurts and promotes newly recognized death/instakill notes)
          let fixedCharts = s.charts;
          if (s.isMod && s.charts) {
            const nextCharts: typeof s.charts = {};
            Object.entries(s.charts).forEach(([diffKey, ch]) => {
              if (!ch) return;
              let changed = false;
              const updatedNotes = ch.notes.map((n) => {
                if (!n.noteType) return n;
                const nextKind = classifyNoteKind(n.noteType);
                if (n.noteKind === 'hurt') {
                  const lowType = n.noteType.toLowerCase();
                  if (!HURT_NOTE_KEYWORD_RE.test(lowType) && nextKind !== n.noteKind) {
                    changed = true;
                    return { ...n, noteKind: nextKind };
                  }
                  if (nextKind === 'instakill') {
                    changed = true;
                    return { ...n, noteKind: 'instakill' as const };
                  }
                  return n;
                }
                if (
                  n.noteKind !== 'instakill' &&
                  (nextKind === 'instakill' || nextKind === 'warning')
                ) {
                  changed = true;
                  return { ...n, noteKind: nextKind };
                }
                return n;
              });
              const updatedChart: NormalizedChart = changed
                ? { ...ch, notes: updatedNotes }
                : ch;
              (nextCharts as Record<string, NormalizedChart>)[diffKey] = updatedChart;
            });
            fixedCharts = nextCharts;
          }

          return {
            ...s,
            charts: fixedCharts,
            packIconUrl: rehydrateUrl(s.packIconUrl, blobMap, keyToObjectUrl, referencedKeys),
            noteSheet: noteSheet?.imageUrl ? noteSheet : null,
            hurtNoteSheet: hurtNoteSheet?.imageUrl ? hurtNoteSheet : null,
            instakillNoteSheet: instakillNoteSheet?.imageUrl ? instakillNoteSheet : null,
            noteSplashSheet: noteSplashSheet?.imageUrl ? noteSplashSheet : null,
            healthBar: healthBar?.imageUrl ? healthBar : null,
            punchEventArtUrl: rehydrateUrl(s.punchEventArtUrl, blobMap, keyToObjectUrl, referencedKeys),
            availableNoteStyles: normalStyles.length > 0 ? normalStyles : undefined,
            selectedNoteStyleId,
            instBuffer: null,
            voicesBuffer: null,
            voicesOpponentBuffer: null,
            instFile: deserializeAudioFileRef(sRaw.instFile, blobMap),
            voicesFile: deserializeAudioFileRef(sRaw.voicesFile, blobMap),
            voicesOpponentFile: deserializeAudioFileRef(sRaw.voicesOpponentFile, blobMap),
          };
        };

        const importedMods = Array.isArray(raw.importedMods)
          ? (raw.importedMods as Record<string, unknown>[]).map(hydrateSong)
          : [];
        const customSongs = Array.isArray(raw.customSongs)
          ? (raw.customSongs as Record<string, unknown>[]).map(hydrateSong)
          : [];
        const customCharacters = Array.isArray(raw.customCharacters)
          ? (raw.customCharacters as CharacterConfig[]).map((c) => ({
              ...c,
              imageUrl: rehydrateUrl(c.imageUrl, blobMap, keyToObjectUrl, referencedKeys),
              sparrowUrl: rehydrateUrl(c.sparrowUrl, blobMap, keyToObjectUrl, referencedKeys),
              iconUrl: rehydrateUrl(c.iconUrl, blobMap, keyToObjectUrl, referencedKeys),
            }))
          : [];
        const customStages = Array.isArray(raw.customStages)
          ? (raw.customStages as StageConfig[]).map((st) => ({
              ...st,
              layers: st.layers.map((l) => ({
                ...l,
                imageUrl: rehydrateUrl(l.imageUrl, blobMap, keyToObjectUrl, referencedKeys),
              })),
            }))
          : [];

        const buildImportedNoteConfig = (
          id: string,
          name: string,
          imageUrl: string | undefined,
          noteSheet: ModNoteStyleOption['sheet'] | null
        ): CustomNoteTypeConfig => {
          const low = `${id} ${name}`.toLowerCase();
          const isKill = INSTAKILL_NOTE_KEYWORD_RE.test(low);
          const isHurt = !isKill && HURT_NOTE_KEYWORD_RE.test(low);
          const isWarn = !isKill && !isHurt && WARNING_NOTE_KEYWORD_RE.test(low);

          if (isKill) {
            return {
              id,
              name,
              description: `Imported mod instakill note (${name})`,
              shape: 'skull',
              fillColor: '#18181B',
              borderColor: '#DC2626',
              badgeText: '☠',
              imageUrl,
              noteSheet,
              hitAction: 'kill',
              hitHealthDelta: -2.0,
              hitScoreDelta: -500,
              hitBreaksCombo: true,
              hitCharTarget: 'bf',
              hitAnim: 'hurt',
              hitSfx: 'miss',
              botplayShouldHit: false,
              opponentTriggerAnim: false,
              screenShakeOnHit: true,
              screenFlashOnHit: true,
              missAction: 'ignore',
              missHealthDelta: 0,
              missBreaksCombo: false,
              missCharTarget: 'none',
              missAnim: '',
              missSfx: 'none',
            };
          }
          if (isHurt) {
            return {
              id,
              name,
              description: `Imported mod hurt note (${name})`,
              shape: 'hazard',
              fillColor: '#EF4444',
              borderColor: '#09090B',
              badgeText: '✕',
              imageUrl,
              noteSheet,
              hitAction: 'damage',
              hitHealthDelta: -0.34,
              hitScoreDelta: -150,
              hitBreaksCombo: true,
              hitCharTarget: 'bf',
              hitAnim: 'hurt',
              hitSfx: 'miss',
              botplayShouldHit: false,
              opponentTriggerAnim: false,
              screenShakeOnHit: true,
              screenFlashOnHit: false,
              missAction: 'ignore',
              missHealthDelta: 0,
              missBreaksCombo: false,
              missCharTarget: 'none',
              missAnim: '',
              missSfx: 'none',
            };
          }
          if (isWarn) {
            return {
              id,
              name,
              description: `Imported mod warning/parry note (${name})`,
              shape: 'warning',
              fillColor: '#FACC15',
              borderColor: '#09090B',
              badgeText: '!',
              imageUrl,
              noteSheet,
              hitAction: 'normal',
              hitHealthDelta: 0.05,
              hitScoreDelta: 150,
              hitBreaksCombo: false,
              hitCharTarget: 'bf',
              hitAnim: 'dodge',
              hitSfx: 'shoot',
              botplayShouldHit: true,
              opponentTriggerAnim: true,
              screenShakeOnHit: true,
              screenFlashOnHit: true,
              missAction: 'damage',
              missHealthDelta: -0.45,
              missBreaksCombo: true,
              missCharTarget: 'bf',
              missAnim: 'hurt',
              missSfx: 'shoot',
            };
          }
          return {
            id,
            name,
            description: `Imported mod custom note (${name})`,
            shape: 'arrow',
            fillColor: '#38BDF8',
            borderColor: '#000000',
            imageUrl,
            noteSheet,
            hitAction: 'normal',
            hitHealthDelta: 0.04,
            hitScoreDelta: 0,
            hitBreaksCombo: false,
            hitCharTarget: 'bf',
            hitAnim: '',
            hitSfx: 'hitsound',
            botplayShouldHit: true,
            opponentTriggerAnim: true,
            screenShakeOnHit: false,
            screenFlashOnHit: false,
            missAction: 'normal',
            missHealthDelta: -0.095,
            missBreaksCombo: true,
            missCharTarget: 'bf',
            missAnim: '',
            missSfx: 'miss',
          };
        };

        let salvagedPunchArtUrl: string | undefined;
        let salvagedPunchFrame: SongEntry['punchEventFrame'] = null;
        const customNoteTypesMap = new Map<string, CustomNoteTypeConfig>();
        if (Array.isArray(raw.customNoteTypes)) {
          (raw.customNoteTypes as CustomNoteTypeConfig[]).forEach((nt) => {
            const noteSheet = nt.noteSheet?.imageUrl
              ? {
                  ...nt.noteSheet,
                  imageUrl:
                    rehydrateUrl(nt.noteSheet.imageUrl, blobMap, keyToObjectUrl, referencedKeys) || '',
                }
              : null;
            const imgUrl = rehydrateUrl(nt.imageUrl, blobMap, keyToObjectUrl, referencedKeys);
            // Strip misclassified punch/dodge event artwork from Note Creator (while salvaging its art for Punch events!)
            if (isLikelyEventGraphicSheet(noteSheet, `${nt.id} ${nt.name}`)) {
              if (!salvagedPunchArtUrl && (imgUrl || noteSheet?.imageUrl)) {
                salvagedPunchArtUrl = noteSheet?.imageUrl || imgUrl;
                salvagedPunchFrame = noteSheet?.notes.find(Boolean) || null;
              }
              return;
            }
            const wasAutoV28Hurt =
              nt.hitAction === 'damage' &&
              (nt.description?.startsWith('Imported mod hurt note') ||
                nt.description?.startsWith('Imported mod damage note')) &&
              !HURT_NOTE_KEYWORD_RE.test(nt.id) &&
              !HURT_NOTE_KEYWORD_RE.test(nt.name);
            const normalizedNt = wasAutoV28Hurt
              ? buildImportedNoteConfig(nt.id, nt.name, imgUrl, noteSheet?.imageUrl ? noteSheet : null)
              : {
                  ...nt,
                  imageUrl: imgUrl,
                  noteSheet: noteSheet?.imageUrl ? noteSheet : null,
                };
            customNoteTypesMap.set(nt.id.toLowerCase(), normalizedNt);
          });
        }

        // Promote extracted non-default sheets into CustomNoteTypeConfigs with accurate pressable vs hurt behavior
        for (const hStyle of extractedHurtStyles) {
          const cleanId = (hStyle.name || hStyle.id).trim();
          const low = cleanId.toLowerCase();
          const compact = low.replace(/[\s_-]+/g, '');
          if (!cleanId || customNoteTypesMap.has(low) || customNoteTypesMap.has(compact)) continue;
          if (isLikelyEventGraphicSheet(hStyle.sheet, `${hStyle.id} ${hStyle.name}`)) {
            if (!salvagedPunchArtUrl && hStyle.sheet.imageUrl) {
              salvagedPunchArtUrl = hStyle.sheet.imageUrl;
              salvagedPunchFrame = hStyle.sheet.notes.find(Boolean) || null;
            }
            continue;
          }
          customNoteTypesMap.set(
            low,
            buildImportedNoteConfig(cleanId, hStyle.name, hStyle.sheet.imageUrl, hStyle.sheet)
          );
        }
        const customNoteTypes = Array.from(customNoteTypesMap.values());

        if (salvagedPunchArtUrl) {
          importedMods.forEach((modSong) => {
            if (!modSong.punchEventArtUrl) {
              modSong.punchEventArtUrl = salvagedPunchArtUrl;
              modSong.punchEventFrame = salvagedPunchFrame;
            }
          });
        }

        const assets: ModAsset[] = Array.isArray(raw.assets)
          ? (raw.assets as Array<Record<string, unknown>>).map((a) => ({
              id: String(a.id || ''),
              name: String(a.name || ''),
              path: String(a.path || ''),
              kind: (a.kind as ModAsset['kind']) || 'script',
              size: Number(a.size || 0),
              width: a.width !== undefined ? Number(a.width) : undefined,
              height: a.height !== undefined ? Number(a.height) : undefined,
              url: rehydrateUrl(a.url as string | undefined, blobMap, keyToObjectUrl, referencedKeys),
              file: deserializeAudioFileRef(a.file, blobMap) || undefined,
            }))
          : [];

        const rawFont = raw.customFont as { name?: string; file?: unknown } | null | undefined;
        const customFont =
          rawFont?.name && rawFont.file
            ? { name: String(rawFont.name), file: deserializeAudioFileRef(rawFont.file, blobMap) }
            : null;

        resolve({
          importedMods,
          customSongs,
          customCharacters,
          customStages,
          customNoteTypes,
          assets,
          customFont,
          savedAt: Number(raw.savedAt || Date.now()),
        });
      };

      tx.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}
