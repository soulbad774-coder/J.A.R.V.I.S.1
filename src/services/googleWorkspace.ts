import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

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

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Strictly in-memory token store (NEVER stored in localStorage or sessionStorage)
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
  return onAuthStateChanged(auth, (user) => {
    if (!user && connectedAccounts.length > 0) {
      tokenStore.clear();
      connectedAccounts = [];
      notifyListeners();
    }
  });
}

/**
 * Opens the official Google Account Chooser (prompt: select_account) so the user
 * can choose any available Google account and authorize Workspace permissions.
 * Supports connecting multiple Google accounts simultaneously.
 */
export async function connectGoogleAccount(loginHint?: string): Promise<GoogleConnectedAccount> {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const customParams: Record<string, string> = {
    prompt: 'select_account',
  };
  if (loginHint) {
    customParams.login_hint = loginHint;
  }
  provider.setCustomParameters(customParams);

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  const email = result.user.email;

  if (!accessToken || !email) {
    throw new Error('Google sign-in did not return an authorized Workspace access token.');
  }

  const key = email.toLowerCase();
  tokenStore.set(key, accessToken);

  const existing = connectedAccounts.find((a) => a.email.toLowerCase() === key);
  const nextAccount: GoogleConnectedAccount = {
    email,
    displayName: result.user.displayName || email.split('@')[0],
    photoURL: result.user.photoURL ?? undefined,
    uid: result.user.uid,
    scopes: [...GOOGLE_WORKSPACE_SCOPES],
    connectedAt: new Date().toISOString(),
    isDefault: existing ? existing.isDefault : connectedAccounts.length === 0,
  };

  connectedAccounts = [
    ...connectedAccounts.filter((a) => a.email.toLowerCase() !== key),
    nextAccount,
  ];
  notifyListeners();
  return nextAccount;
}

export async function disconnectGoogleAccount(email?: string): Promise<void> {
  if (!email) {
    tokenStore.clear();
    connectedAccounts = [];
    try {
      await auth.signOut();
    } catch {
      // ignore signOut errors
    }
    notifyListeners();
    return;
  }

  const key = email.toLowerCase();
  tokenStore.delete(key);
  connectedAccounts = connectedAccounts.filter((a) => a.email.toLowerCase() !== key);

  if (connectedAccounts.length > 0 && !connectedAccounts.some((a) => a.isDefault)) {
    connectedAccounts[0] = { ...connectedAccounts[0], isDefault: true };
  } else if (connectedAccounts.length === 0) {
    try {
      await auth.signOut();
    } catch {
      // ignore
    }
  }
  notifyListeners();
}

function requireToken(email: string): string {
  const token = getGoogleAccessToken(email);
  if (!token) {
    throw new Error(
      `Session token for ${email} is no longer in memory. Please reconnect via Continue with Google.`
    );
  }
  return token;
}

// --- Real Official Google Drive API ---
export async function searchGoogleDrive(
  email: string,
  query: string
): Promise<Array<{ id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime?: string }>> {
  const token = requireToken(email);
  const escaped = query.replace(/'/g, "\\'");
  const q = escaped
    ? `trashed = false and name contains '${escaped}'`
    : 'trashed = false';
  const params = new URLSearchParams({
    q,
    pageSize: '10',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,webViewLink,modifiedTime)',
  });
  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Drive API error (${res.status})`);
  }
  return data.files ?? [];
}

export async function createGoogleDriveFolder(
  email: string,
  folderName: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const token = requireToken(email);
  const res = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Drive folder creation failed (${res.status})`);
  }
  return data;
}

export async function uploadFileToGoogleDrive(
  email: string,
  params: {
    name: string;
    mimeType: string;
    contentBase64?: string;
    textContent?: string;
    parentFolderId?: string;
  }
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const token = requireToken(email);
  const boundary = `jarvis_boundary_${Date.now()}`;
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType: params.mimeType || 'application/octet-stream',
  };
  if (params.parentFolderId) {
    metadata.parents = [params.parentFolderId];
  }

  let bodyBlob: Blob;
  if (params.contentBase64) {
    const binary = atob(params.contentBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    bodyBlob = new Blob(
      [
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
        JSON.stringify(metadata),
        `\r\n--${boundary}\r\nContent-Type: ${params.mimeType || 'application/octet-stream'}\r\n\r\n`,
        bytes,
        `\r\n--${boundary}--`,
      ],
      { type: `multipart/related; boundary=${boundary}` }
    );
  } else {
    bodyBlob = new Blob(
      [
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
        JSON.stringify(metadata),
        `\r\n--${boundary}\r\nContent-Type: ${params.mimeType || 'text/plain'}\r\n\r\n`,
        params.textContent ?? '',
        `\r\n--${boundary}--`,
      ],
      { type: `multipart/related; boundary=${boundary}` }
    );
  }

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Drive upload failed (${res.status})`);
  }
  return data;
}

// --- Real Official Gmail API ---
export async function searchGmailMessages(
  email: string,
  query: string
): Promise<Array<{ id: string; subject: string; from: string; snippet: string }>> {
  const token = requireToken(email);
  const params = new URLSearchParams({ maxResults: '5' });
  if (query.trim()) params.set('q', query.trim());
  const listRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const listData = await listRes.json();
  if (!listRes.ok) {
    throw new Error(listData?.error?.message || `Gmail search failed (${listRes.status})`);
  }
  const ids: Array<{ id: string }> = listData.messages ?? [];
  const results: Array<{ id: string; subject: string; from: string; snippet: string }> = [];
  for (const item of ids.slice(0, 5)) {
    const msgRes = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${item.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!msgRes.ok) continue;
    const msg = await msgRes.json();
    const headers: Array<{ name: string; value: string }> = msg.payload?.headers ?? [];
    results.push({
      id: item.id,
      subject: headers.find((h) => h.name === 'Subject')?.value || '(No subject)',
      from: headers.find((h) => h.name === 'From')?.value || 'Unknown',
      snippet: msg.snippet || '',
    });
  }
  return results;
}

function base64UrlEncodeUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sendGmailMessage(
  email: string,
  params: {
    to: string;
    subject: string;
    body: string;
    attachment?: { name: string; mimeType: string; contentBase64: string };
  }
): Promise<{ id: string; threadId?: string }> {
  const token = requireToken(email);
  let rawMime: string;
  if (params.attachment) {
    const boundary = `jarvis_mail_${Date.now()}`;
    rawMime = [
      `To: ${params.to}`,
      `Subject: ${params.subject}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      '',
      params.body,
      `--${boundary}`,
      `Content-Type: ${params.attachment.mimeType}; name="${params.attachment.name}"`,
      `Content-Disposition: attachment; filename="${params.attachment.name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      params.attachment.contentBase64,
      `--${boundary}--`,
    ].join('\r\n');
  } else {
    rawMime = [
      `To: ${params.to}`,
      `Subject: ${params.subject}`,
      'Content-Type: text/plain; charset="UTF-8"',
      '',
      params.body,
    ].join('\r\n');
  }

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: base64UrlEncodeUtf8(rawMime) }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Gmail send failed (${res.status})`);
  }
  return data;
}

// --- Real Official Google Calendar API ---
export async function listCalendarEvents(
  email: string
): Promise<Array<{ id: string; summary: string; start: string; htmlLink?: string }>> {
  const token = requireToken(email);
  const params = new URLSearchParams({
    timeMin: new Date().toISOString(),
    maxResults: '8',
    singleEvents: 'true',
    orderBy: 'startTime',
  });
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Calendar list failed (${res.status})`);
  }
  return (data.items ?? []).map((ev: { id: string; summary?: string; start?: { dateTime?: string; date?: string }; htmlLink?: string }) => ({
    id: ev.id,
    summary: ev.summary || '(Untitled event)',
    start: ev.start?.dateTime || ev.start?.date || '',
    htmlLink: ev.htmlLink,
  }));
}

export async function createCalendarEvent(
  email: string,
  params: { summary: string; startIso: string; endIso?: string; description?: string }
): Promise<{ id: string; summary: string; htmlLink?: string }> {
  const token = requireToken(email);
  const startDate = new Date(params.startIso);
  const validStart = Number.isNaN(startDate.getTime())
    ? new Date(Date.now() + 60 * 60 * 1000)
    : startDate;
  const endDate = params.endIso
    ? new Date(params.endIso)
    : new Date(validStart.getTime() + 60 * 60 * 1000);
  const validEnd = Number.isNaN(endDate.getTime())
    ? new Date(validStart.getTime() + 60 * 60 * 1000)
    : endDate;

  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: params.summary,
      description: params.description || 'Scheduled via J.A.R.V.I.S.',
      start: { dateTime: validStart.toISOString() },
      end: { dateTime: validEnd.toISOString() },
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Calendar event creation failed (${res.status})`);
  }
  return data;
}

// --- Real Official Google Docs, Sheets & Contacts APIs ---
export async function createGoogleDoc(
  email: string,
  title: string
): Promise<{ documentId: string; title: string }> {
  const token = requireToken(email);
  const res = await fetch('https://docs.googleapis.com/v1/documents', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Docs creation failed (${res.status})`);
  }
  return { documentId: data.documentId, title: data.title };
}

export async function createGoogleSheet(
  email: string,
  title: string
): Promise<{ spreadsheetId: string; spreadsheetUrl?: string }> {
  const token = requireToken(email);
  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ properties: { title } }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Sheets creation failed (${res.status})`);
  }
  return { spreadsheetId: data.spreadsheetId, spreadsheetUrl: data.spreadsheetUrl };
}

export async function searchGoogleContacts(
  email: string,
  query: string
): Promise<Array<{ name: string; email?: string; phone?: string }>> {
  const token = requireToken(email);
  const params = new URLSearchParams({
    query: query.trim() || 'a',
    readMask: 'names,emailAddresses,phoneNumbers',
    pageSize: '8',
  });
  const res = await fetch(
    `https://people.googleapis.com/v1/people:searchContacts?${params.toString()}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Contacts search failed (${res.status})`);
  }
  return (data.results ?? []).map(
    (r: {
      person?: {
        names?: Array<{ displayName?: string }>;
        emailAddresses?: Array<{ value?: string }>;
        phoneNumbers?: Array<{ value?: string }>;
      };
    }) => ({
      name: r.person?.names?.[0]?.displayName || 'Unnamed Contact',
      email: r.person?.emailAddresses?.[0]?.value,
      phone: r.person?.phoneNumbers?.[0]?.value,
    })
  );
}
