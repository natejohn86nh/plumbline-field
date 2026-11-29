import { sha256Hex } from "./integrity.ts";
import { mirrorVault } from "./native.ts";
import type { CaseFile } from "./types";

const VAULT_KEY = "plumbline-field-v1";
const DB_NAME = "plumbline-field";
const STORE = "photos";

type Wrapped = { salt: string; iv: string; data: string };

let keyCache: CryptoKey | null = null;

function bytesToB64(bytes: Uint8Array): string {
  let text = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(text);
}

function b64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function derive(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 120000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encrypt(key: CryptoKey, plain: BufferSource): Promise<{ iv: string; data: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return { iv: bytesToB64(iv), data: bytesToB64(cipher) };
}

async function decrypt(key: CryptoKey, iv: string, data: string): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(iv) }, key, b64ToBytes(data));
}

export function vaultExists(): boolean {
  if (typeof localStorage === "undefined") return false;
  return localStorage.getItem(VAULT_KEY) != null;
}

export async function createVault(passphrase: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  keyCache = await derive(passphrase, salt);
  const sealed = await encrypt(keyCache, new TextEncoder().encode("[]"));
  const wrapped: Wrapped = { salt: bytesToB64(salt), iv: sealed.iv, data: sealed.data };
  localStorage.setItem(VAULT_KEY, JSON.stringify(wrapped));
  await mirrorVault(JSON.stringify(wrapped));
}

export async function unlockVault(passphrase: string): Promise<CaseFile[]> {
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) throw new Error("No notebook on this device.");
  const wrapped = JSON.parse(raw) as Wrapped;
  keyCache = await derive(passphrase, b64ToBytes(wrapped.salt));
  try {
    const plain = await decrypt(keyCache, wrapped.iv, wrapped.data);
    return JSON.parse(new TextDecoder().decode(plain)) as CaseFile[];
  } catch {
    keyCache = null;
    throw new Error("Passphrase does not open this notebook.");
  }
}

export async function saveCases(cases: CaseFile[]): Promise<void> {
  if (!keyCache) throw new Error("Notebook is locked.");
  const raw = localStorage.getItem(VAULT_KEY);
  if (!raw) throw new Error("No notebook on this device.");
  const wrapped = JSON.parse(raw) as Wrapped;
  const sealed = await encrypt(keyCache, new TextEncoder().encode(JSON.stringify(cases)));
  const next: Wrapped = { salt: wrapped.salt, iv: sealed.iv, data: sealed.data };
  localStorage.setItem(VAULT_KEY, JSON.stringify(next));
  await mirrorVault(JSON.stringify(next));
}

export function lockVault(): void {
  keyCache = null;
}

function photoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(STORE);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

export async function putPhoto(id: string, bytes: ArrayBuffer): Promise<string> {
  if (!keyCache) throw new Error("Notebook is locked.");
  const hash = await sha256Hex(bytes);
  const sealed = await encrypt(keyCache, bytes);
  const db = await photoDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(sealed, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return hash;
}

export async function getPhoto(id: string): Promise<ArrayBuffer | null> {
  if (!keyCache) return null;
  const db = await photoDb();
  const sealed = await new Promise<{ iv: string; data: string } | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result as { iv: string; data: string } | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  if (!sealed) return null;
  return decrypt(keyCache, sealed.iv, sealed.data);
}
