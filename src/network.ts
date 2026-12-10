import {
  Client,
  ConnectedEmployee,
  DatabaseSnapshot,
  DesktopServerInfo,
  Employee,
  EmployeeRole,
  Invoice,
  OfflineQueueItem,
  Order,
  PublicEmployeeInfo,
} from './types';

export function isElectronApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.desktopApp?.isElectron);
}

export function isElectronAdmin(): boolean {
  return isElectronApp() && window.desktopApp?.mode === 'admin';
}

export function isElectronEmployee(): boolean {
  return isElectronApp() && window.desktopApp?.mode === 'employee';
}

export function isStandaloneEmployeeMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (isElectronEmployee()) return true;
  if (window.__LASER_CRM_MODE__ === 'employee') return true;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('app')?.toLowerCase() === 'employee') return true;
  } catch {
    // ignore
  }
  return window.location.hash.replace(/^#/, '').toLowerCase() === 'employee';
}

function isValidIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isValidDomainName(host: string): boolean {
  if (!host || host.length > 253) return false;
  if (!host.includes('.')) return false;
  const labels = host.split('.');
  if (labels.some((l) => !l || l.length > 63 || !/^[a-z0-9-]+$/i.test(l) || l.startsWith('-') || l.endsWith('-'))) {
    return false;
  }
  const tld = labels[labels.length - 1];
  return /^[a-z]{2,}$/i.test(tld);
}

export function validateServerUrl(raw: string): { ok: boolean; url?: string; error?: string } {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'يرجى إدخال رابط الخادم (مثال: https://your-server.koyeb.app أو http://192.168.1.100:3000)',
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      error: 'رابط الخادم غير صالح — يجب ألا يحتوي على مسافات',
    };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      ok: false,
      error: 'رابط الخادم غير صالح — يجب أن يبدأ بـ http:// أو https:// (مثال: https://your-server.koyeb.app أو http://192.168.1.100:3000)',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'صيغة رابط الخادم غير صالحة — تأكد من كتابة الرابط بشكل صحيح',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'بروتوكول الخادم غير مدعوم — استخدم http:// أو https:// فقط',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalhost = host === 'localhost' || host === '[::1]' || host === '::1';
  if (!host || (!isLocalhost && !isValidIpv4(host) && !isValidDomainName(host))) {
    return {
      ok: false,
      error: 'عنوان الخادم غير صالح — أدخل رابطاً حقيقياً مثل https://your-server.koyeb.app أو http://192.168.1.100:3000',
    };
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return {
        ok: false,
        error: 'رقم المنفذ (Port) في رابط الخادم غير صالح',
      };
    }
  }

  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath.replace(/\/(?:api\/health|api|ws)$/i, '');
  const cleanUrl = `${parsed.origin}${cleanPath}`;
  return { ok: true, url: cleanUrl };
}

export function normalizeServerUrl(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const validated = validateServerUrl(s);
  if (validated.ok && validated.url) {
    return validated.url;
  }
  return s.replace(/\/+$/, '');
}

export function isRemoteHttpsUrl(url: string): boolean {
  const v = validateServerUrl(url);
  return Boolean(v.ok && v.url && /^https:\/\//i.test(v.url));
}

export function toWsUrl(httpUrl: string, query: string): string {
  const base = normalizeServerUrl(httpUrl);
  const wsBase = base.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  return `${wsBase}/ws?${query}`;
}

function timeoutForUrl(url: string, localMs: number, cloudMs: number): number {
  return /^https:\/\//i.test(url) ? cloudMs : localMs;
}

async function fetchJsonWithTimeout<T = Record<string, unknown>>(
  url: string,
  options: RequestInit = {},
  timeoutMs = 10000
): Promise<{ ok: boolean; status: number; data?: T; networkError?: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(timer);
    let data: T | undefined;
    try {
      data = (await res.json()) as T;
    } catch {
      data = undefined;
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      error: (data as { error?: string } | undefined)?.error,
    };
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      networkError: true,
      error: isAbort
        ? 'انتهت مهلة الاتصال بالخادم — إذا كان الخادم السحابي في وضع السكون، أعد المحاولة بعد ثوانٍ'
        : 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت',
    };
  }
}

export async function checkServerHealth(serverUrl: string): Promise<{
  ok: boolean;
  info?: DesktopServerInfo;
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) {
    return { ok: false, error: v.error || 'رابط الخادم غير صالح' };
  }

  const res = await fetchJsonWithTimeout<DesktopServerInfo & { ok?: boolean }>(
    `${v.url}/api/health`,
    { method: 'GET' },
    timeoutForUrl(v.url, 8000, 35000)
  );
  const isLaserCrmServer =
    res.ok &&
    res.data &&
    res.data.ok === true &&
    (res.data.mode === 'admin' || res.data.mode === 'cloud' || typeof res.data.port === 'number');

  if (isLaserCrmServer && res.data) {
    return { ok: true, info: res.data };
  }

  if (res.ok && !isLaserCrmServer) {
    return { ok: false, error: 'الرابط لا يشير إلى خادم LASER CRM صالح' };
  }

  return { ok: false, error: res.error || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت' };
}

export async function fetchPublicEmployees(serverUrl: string): Promise<{
  ok: boolean;
  employees: PublicEmployeeInfo[];
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) {
    return { ok: false, employees: [], error: v.error || 'رابط الخادم غير صالح' };
  }

  const res = await fetchJsonWithTimeout<{ ok?: boolean; employees?: PublicEmployeeInfo[]; error?: string }>(
    `${v.url}/api/employees/public`,
    { method: 'GET' },
    timeoutForUrl(v.url, 8000, 25000)
  );
  if (res.ok && res.data?.ok && Array.isArray(res.data.employees)) {
    return { ok: true, employees: res.data.employees };
  }
  return { ok: false, employees: [], error: res.error || 'تعذر جلب قائمة الموظفين من الخادم' };
}

export async function loginEmployeeRemote(
  serverUrl: string,
  employeeId: string,
  pinCode: string
): Promise<{
  ok: boolean;
  status: number;
  networkError?: boolean;
  code?: string;
  error?: string;
  token?: string;
  employee?: Employee;
  snapshot?: DatabaseSnapshot;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) {
    return {
      ok: false,
      status: 0,
      networkError: true,
      error: v.error || 'رابط الخادم غير صالح',
    };
  }

  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    code?: string;
    error?: string;
    token?: string;
    employee?: Employee;
    snapshot?: DatabaseSnapshot;
  }>(
    `${v.url}/api/auth/login`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ employee_id: employeeId, pin_code: pinCode }),
    },
    timeoutForUrl(v.url, 10000, 25000)
  );

  if (res.networkError) {
    return {
      ok: false,
      status: 0,
      networkError: true,
      error: res.error || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت',
    };
  }

  if (res.ok && res.data?.ok && res.data.token && res.data.employee) {
    return {
      ok: true,
      status: res.status,
      token: res.data.token,
      employee: res.data.employee,
      snapshot: res.data.snapshot,
    };
  }

  return {
    ok: false,
    status: res.status,
    code: res.data?.code,
    error: res.data?.error || 'فشل تسجيل الدخول',
  };
}

export async function logoutEmployeeRemote(serverUrl: string, token: string): Promise<void> {
  if (!token) return;
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) return;
  await fetchJsonWithTimeout(
    `${v.url}/api/auth/logout`,
    {
      method: 'POST',
      headers: { 'X-Employee-Token': token },
    },
    timeoutForUrl(v.url, 4000, 8000)
  );
}

export async function fetchAdminSnapshot(serverUrl: string): Promise<{
  ok: boolean;
  snapshot?: DatabaseSnapshot;
  connectedEmployees?: ConnectedEmployee[];
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) {
    return { ok: false, error: v.error || 'رابط الخادم غير صالح' };
  }

  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    snapshot?: DatabaseSnapshot;
    connectedEmployees?: ConnectedEmployee[];
    error?: string;
  }>(
    `${v.url}/api/snapshot`,
    {
      method: 'GET',
      headers: { 'X-Client-Role': 'admin' },
    },
    timeoutForUrl(v.url, 10000, 35000)
  );
  if (res.ok && res.data?.ok && res.data.snapshot) {
    return {
      ok: true,
      snapshot: res.data.snapshot,
      connectedEmployees: res.data.connectedEmployees || [],
    };
  }
  return { ok: false, error: res.error || 'تعذر جلب البيانات من الخادم' };
}

export async function pushAdminSnapshot(
  serverUrl: string,
  snapshot: DatabaseSnapshot
): Promise<{
  ok: boolean;
  connectedEmployees?: ConnectedEmployee[];
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) {
    return { ok: false, error: v.error || 'رابط الخادم غير صالح' };
  }

  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    connectedEmployees?: ConnectedEmployee[];
    error?: string;
  }>(
    `${v.url}/api/snapshot`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Role': 'admin',
      },
      body: JSON.stringify({ snapshot }),
    },
    timeoutForUrl(v.url, 12000, 30000)
  );
  if (res.ok && res.data?.ok) {
    return { ok: true, connectedEmployees: res.data.connectedEmployees };
  }
  return { ok: false, error: res.error || 'تعذر حفظ التغييرات على الخادم' };
}

export async function createEmployeeRemote(
  serverUrl: string,
  payload: { id?: string; name: string; pin_code: string; role: EmployeeRole; is_active?: boolean }
): Promise<{
  ok: boolean;
  employee?: Employee;
  snapshot?: DatabaseSnapshot;
  connectedEmployees?: ConnectedEmployee[];
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) return { ok: false, error: v.error || 'رابط الخادم غير صالح' };

  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    employee?: Employee;
    snapshot?: DatabaseSnapshot;
    connectedEmployees?: ConnectedEmployee[];
    error?: string;
  }>(
    `${v.url}/api/admin/employees`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Role': 'admin',
      },
      body: JSON.stringify(payload),
    },
    10000
  );
  if (res.ok && res.data?.ok) {
    return {
      ok: true,
      employee: res.data.employee,
      snapshot: res.data.snapshot,
      connectedEmployees: res.data.connectedEmployees,
    };
  }
  return { ok: false, error: res.error || 'تعذر إنشاء الموظف على الخادم' };
}

export async function updateEmployeeRemote(
  serverUrl: string,
  employeeId: string,
  payload: { name?: string; pin_code?: string; role?: EmployeeRole; is_active?: boolean }
): Promise<{
  ok: boolean;
  employee?: Employee;
  snapshot?: DatabaseSnapshot;
  connectedEmployees?: ConnectedEmployee[];
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) return { ok: false, error: v.error || 'رابط الخادم غير صالح' };

  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    employee?: Employee;
    snapshot?: DatabaseSnapshot;
    connectedEmployees?: ConnectedEmployee[];
    error?: string;
  }>(
    `${v.url}/api/admin/employees/${encodeURIComponent(employeeId)}`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Role': 'admin',
      },
      body: JSON.stringify(payload),
    },
    10000
  );
  if (res.ok && res.data?.ok) {
    return {
      ok: true,
      employee: res.data.employee,
      snapshot: res.data.snapshot,
      connectedEmployees: res.data.connectedEmployees,
    };
  }
  return { ok: false, error: res.error || 'تعذر تحديث بيانات الموظف على الخادم' };
}

export async function deleteEmployeeRemote(
  serverUrl: string,
  employeeId: string
): Promise<{
  ok: boolean;
  deletedId?: string;
  snapshot?: DatabaseSnapshot;
  connectedEmployees?: ConnectedEmployee[];
  error?: string;
}> {
  const v = validateServerUrl(serverUrl);
  if (!v.ok || !v.url) return { ok: false, error: v.error || 'رابط الخادم غير صالح' };

  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    deletedId?: string;
    snapshot?: DatabaseSnapshot;
    connectedEmployees?: ConnectedEmployee[];
    error?: string;
  }>(
    `${v.url}/api/admin/employees/${encodeURIComponent(employeeId)}`,
    {
      method: 'DELETE',
      headers: {
        'X-Client-Role': 'admin',
      },
    },
    10000
  );
  if (res.ok && res.data?.ok) {
    return {
      ok: true,
      deletedId: res.data.deletedId,
      snapshot: res.data.snapshot,
      connectedEmployees: res.data.connectedEmployees,
    };
  }
  return { ok: false, error: res.error || 'تعذر حذف الموظف من الخادم' };
}

export async function createClientRemote(
  serverUrl: string,
  employeeId: string,
  token: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  networkError?: boolean;
  code?: string;
  error?: string;
  client?: Client;
  duplicate?: Client;
  snapshot?: DatabaseSnapshot;
}> {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    code?: string;
    error?: string;
    client?: Client;
    duplicate?: Client;
    snapshot?: DatabaseSnapshot;
  }>(
    `${base}/api/employee/client`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Employee-Id': employeeId,
        'X-Employee-Token': token,
      },
      body: JSON.stringify(payload),
    },
    10000
  );

  if (res.networkError) {
    return { ok: false, status: 0, networkError: true, error: res.error };
  }
  return {
    ok: Boolean(res.ok && res.data?.ok),
    status: res.status,
    code: res.data?.code,
    error: res.data?.error,
    client: res.data?.client,
    duplicate: res.data?.duplicate,
    snapshot: res.data?.snapshot,
  };
}

export async function createOrderRemote(
  serverUrl: string,
  employeeId: string,
  token: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  networkError?: boolean;
  code?: string;
  error?: string;
  order?: Order;
  invoice?: Invoice;
  snapshot?: DatabaseSnapshot;
}> {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    code?: string;
    error?: string;
    order?: Order;
    invoice?: Invoice;
    snapshot?: DatabaseSnapshot;
  }>(
    `${base}/api/employee/order`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Employee-Id': employeeId,
        'X-Employee-Token': token,
      },
      body: JSON.stringify(payload),
    },
    15000
  );

  if (res.networkError) {
    return { ok: false, status: 0, networkError: true, error: res.error };
  }
  return {
    ok: Boolean(res.ok && res.data?.ok),
    status: res.status,
    code: res.data?.code,
    error: res.data?.error,
    order: res.data?.order,
    invoice: res.data?.invoice,
    snapshot: res.data?.snapshot,
  };
}

export async function syncOfflineQueueRemote(
  serverUrl: string,
  employeeId: string,
  token: string,
  items: OfflineQueueItem[]
): Promise<{
  ok: boolean;
  status: number;
  networkError?: boolean;
  code?: string;
  error?: string;
  syncedCount?: number;
  snapshot?: DatabaseSnapshot;
}> {
  const base = normalizeServerUrl(serverUrl);
  const res = await fetchJsonWithTimeout<{
    ok?: boolean;
    code?: string;
    error?: string;
    syncedCount?: number;
    snapshot?: DatabaseSnapshot;
  }>(
    `${base}/api/employee/sync-queue`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Employee-Id': employeeId,
        'X-Employee-Token': token,
      },
      body: JSON.stringify({ items }),
    },
    20000
  );

  if (res.networkError) {
    return { ok: false, status: 0, networkError: true, error: res.error };
  }
  return {
    ok: Boolean(res.ok && res.data?.ok),
    status: res.status,
    code: res.data?.code,
    error: res.data?.error,
    syncedCount: res.data?.syncedCount || 0,
    snapshot: res.data?.snapshot,
  };
}

export interface RealtimeSocketCallbacks {
  onOpen: () => void;
  onClose: () => void;
  onDbSync: (snapshot: DatabaseSnapshot) => void;
  onClientsStatus: (connectedEmployees: ConnectedEmployee[]) => void;
  onForceLogout: (reason: string) => void;
  onAuthError: (reason: string) => void;
}

export class RealtimeSocketClient {
  private ws: WebSocket | null = null;
  private url = '';
  private shouldReconnect = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private callbacks: RealtimeSocketCallbacks;
  private boundOnlineHandler: () => void;

  constructor(callbacks: RealtimeSocketCallbacks) {
    this.callbacks = callbacks;
    this.boundOnlineHandler = () => {
      this.reconnectNow();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', this.boundOnlineHandler);
    }
  }

  public connect(wsUrl: string): void {
    this.disconnect();
    this.url = wsUrl;
    this.shouldReconnect = true;
    this.openSocket();
  }

  public reconnectNow(): void {
    if (!this.shouldReconnect || !this.url) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.openSocket();
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  public isOpen(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  private openSocket(): void {
    if (!this.shouldReconnect || !this.url) return;
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.callbacks.onOpen();
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
            } catch {
              // ignore
            }
          }
        }, 12000);
      };

      ws.onmessage = (event) => {
        if (this.ws !== ws) return;
        try {
          const msg = JSON.parse(String(event.data || '{}')) as {
            type?: string;
            snapshot?: DatabaseSnapshot;
            connectedEmployees?: ConnectedEmployee[];
            reason?: string;
          };
          if (msg.type === 'DB_SYNC' && msg.snapshot) {
            this.callbacks.onDbSync(msg.snapshot);
          } else if (msg.type === 'CLIENTS_STATUS' && Array.isArray(msg.connectedEmployees)) {
            this.callbacks.onClientsStatus(msg.connectedEmployees);
          } else if (msg.type === 'WELCOME' && Array.isArray(msg.connectedEmployees)) {
            this.callbacks.onClientsStatus(msg.connectedEmployees);
          } else if (msg.type === 'FORCE_LOGOUT') {
            this.disconnect();
            this.callbacks.onForceLogout(msg.reason || 'تم إيقاف حسابك من قبل الإدارة');
          } else if (msg.type === 'AUTH_ERROR') {
            this.disconnect();
            this.callbacks.onAuthError(msg.reason || 'انتهت جلسة الدخول، يرجى إعادة تسجيل الدخول');
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        // onclose will handle cleanup and reconnect
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.callbacks.onClose();
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.callbacks.onClose();
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || !this.shouldReconnect) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, 3000);
  }
}
