/**
 * Pure frontend Google Workspace stub module (zero Firebase / backend dependencies).
 * Keeps all exported types and helper signatures intact so Vite and TypeScript compile cleanly
 * in standalone frontend / Android APK builds.
 */

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/contacts.readonly',
] as const;

export interface GoogleConnectedAccount {
  email: string;
  displayName: string;
  photoURL?: string;
  uid: string;
  scopes: string[];
  connectedAt: string;
  isDefault: boolean;
}

const tokenStore = new Map<string, string>();
let connectedAccounts: GoogleConnectedAccount[] = [];
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

export function subscribeGoogleAccounts(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getConnectedGoogleAccounts(): GoogleConnectedAccount[] {
  return [...connectedAccounts];
}

export function getActiveGoogleAccount(emailHint?: string): GoogleConnectedAccount | null {
  if (connectedAccounts.length === 0) return null;
  if (emailHint) {
    const lower = emailHint.toLowerCase();
    const matched = connectedAccounts.find(
      (a) =>
        a.email.toLowerCase() === lower ||
        a.email.toLowerCase().includes(lower) ||
        a.displayName.toLowerCase().includes(lower)
    );
    if (matched) return matched;
  }
  return connectedAccounts.find((a) => a.isDefault) ?? connectedAccounts[0];
}

export function setDefaultGoogleAccount(email: string) {
  connectedAccounts = connectedAccounts.map((a) => ({
    ...a,
    isDefault: a.email.toLowerCase() === email.toLowerCase(),
  }));
  notifyListeners();
}

export function getGoogleAccessToken(email: string): string | null {
  return tokenStore.get(email.toLowerCase()) ?? null;
}

export function initGoogleWorkspaceAuth(): () => void {
  return () => {};
}

export async function connectGoogleAccount(_loginHint?: string): Promise<GoogleConnectedAccount> {
  throw new Error(
    'Google Workspace OAuth is not configured on this deployment. Core J.A.R.V.I.S. AI, voice, vision, and developer features operate normally without it.'
  );
}

export async function disconnectGoogleAccount(email?: string): Promise<void> {
  if (!email) {
    tokenStore.clear();
    connectedAccounts = [];
    notifyListeners();
    return;
  }

  const key = email.toLowerCase();
  tokenStore.delete(key);
  connectedAccounts = connectedAccounts.filter((a) => a.email.toLowerCase() !== key);

  if (connectedAccounts.length > 0 && !connectedAccounts.some((a) => a.isDefault)) {
    connectedAccounts[0] = { ...connectedAccounts[0], isDefault: true };
  }
  notifyListeners();
}

function requireToken(email: string): string {
  const token = getGoogleAccessToken(email);
  if (!token) {
    throw new Error(
      `No active Google Workspace session for ${email}. Connect a Google account in Marketplace once Workspace OAuth is configured.`
    );
  }
  return token;
}

export async function searchGoogleDrive(
  email: string,
  _query: string
): Promise<Array<{ id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime?: string }>> {
  requireToken(email);
  return [];
}

export async function createGoogleDriveFolder(
  email: string,
  _folderName: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  requireToken(email);
  throw new Error('Google Drive integration requires Google Workspace OAuth to be configured.');
}

export async function uploadFileToGoogleDrive(
  email: string,
  _params: {
    name: string;
    mimeType: string;
    contentBase64?: string;
    textContent?: string;
    parentFolderId?: string;
  }
): Promise<{ id: string; name: string; webViewLink?: string }> {
  requireToken(email);
  throw new Error('Google Drive upload requires Google Workspace OAuth to be configured.');
}

export async function searchGmailMessages(
  email: string,
  _query: string
): Promise<Array<{ id: string; subject: string; from: string; snippet: string }>> {
  requireToken(email);
  return [];
}

export async function sendGmailMessage(
  email: string,
  _params: {
    to: string;
    subject: string;
    body: string;
    attachment?: { name: string; mimeType: string; contentBase64: string };
  }
): Promise<{ id: string; threadId?: string }> {
  requireToken(email);
  throw new Error('Gmail send requires Google Workspace OAuth to be configured.');
}

export async function listCalendarEvents(
  email: string
): Promise<Array<{ id: string; summary: string; start: string; htmlLink?: string }>> {
  requireToken(email);
  return [];
}

export async function createCalendarEvent(
  email: string,
  _params: { summary: string; startIso: string; endIso?: string; description?: string }
): Promise<{ id: string; summary: string; htmlLink?: string }> {
  requireToken(email);
  throw new Error('Google Calendar integration requires Google Workspace OAuth to be configured.');
}

export async function createGoogleDoc(
  email: string,
  _title: string
): Promise<{ documentId: string; title: string }> {
  requireToken(email);
  throw new Error('Google Docs integration requires Google Workspace OAuth to be configured.');
}

export async function createGoogleSheet(
  email: string,
  _title: string
): Promise<{ spreadsheetId: string; spreadsheetUrl?: string }> {
  requireToken(email);
  throw new Error('Google Sheets integration requires Google Workspace OAuth to be configured.');
}

export async function searchGoogleContacts(
  email: string,
  _query: string
): Promise<Array<{ name: string; email?: string; phone?: string }>> {
  requireToken(email);
  return [];
}
