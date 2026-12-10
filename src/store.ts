import {
  AdminRemoteConfig,
  AdminSyncMode,
  Client,
  ClientTier,
  ClientWithStats,
  ConnectedEmployee,
  DatabaseSnapshot,
  DesktopServerInfo,
  Employee,
  EmployeeRole,
  Expense,
  FollowupPriority,
  Invoice,
  InvoiceStatus,
  MaterialPrice,
  OfflineQueueItem,
  Order,
  Payment,
  PricingItem,
  PublicEmployeeInfo,
  Supplier,
  SupplierBill,
  SupplierWithStats,
} from './types';
import {
  broadcastSync,
  loadAdminRemoteConfig,
  loadDatabaseSnapshot,
  loadEmployeeServerConfig,
  onBroadcastSync,
  registerAutoSave,
  saveAdminRemoteConfig,
  saveDatabaseSnapshot,
  saveEmployeeServerConfig,
} from './platform';
import {
  checkServerHealth,
  createClientRemote,
  createEmployeeRemote,
  createOrderRemote,
  deleteEmployeeRemote,
  fetchAdminSnapshot,
  fetchPublicEmployees,
  isElectronAdmin,
  isElectronApp,
  isStandaloneEmployeeMode,
  loginEmployeeRemote,
  logoutEmployeeRemote,
  normalizeServerUrl,
  pushAdminSnapshot,
  RealtimeSocketClient,
  syncOfflineQueueRemote,
  toWsUrl,
  updateEmployeeRemote,
  validateServerUrl,
} from './network';
import { normalizeArabicName, normalizeDigits, nowISO, todayISO } from './utils';

export const SQLITE_SCHEMA_TEXT = `-- LASER CRM Desktop — SQLite (WAL Mode) Central Schema
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sequences (
  key TEXT PRIMARY KEY,
  next_val INTEGER NOT NULL
);

INSERT OR IGNORE INTO sequences(key, next_val) VALUES
  ('client', 1), ('order', 1), ('invoice', 1), ('material', 1), ('employee', 1), ('expense', 1), ('supplier', 1), ('supplier_bill', 1);

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_code TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin', 'employee')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '',
  tier TEXT NOT NULL DEFAULT 'مفرق' CHECK(tier IN ('مفرق', 'جملة', 'VIP')),
  followup_priority TEXT NOT NULL DEFAULT 'عادية' CHECK(followup_priority IN ('عادية', 'عالية')),
  notes TEXT DEFAULT '',
  created_by TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES clients(id),
  client_name TEXT NOT NULL,
  order_date DATE NOT NULL,
  cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  needs_cost INTEGER NOT NULL DEFAULT 0,
  total_sale DECIMAL(12,2) NOT NULL,
  paid DECIMAL(12,2) NOT NULL,
  remaining DECIMAL(12,2) GENERATED ALWAYS AS (MAX(0, total_sale - paid)) STORED,
  profit DECIMAL(12,2) GENERATED ALWAYS AS (total_sale - cost) STORED,
  invoice_id TEXT,
  photo_path TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  amount DECIMAL(12,2) NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  linked_client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
  notes TEXT DEFAULT '',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS supplier_bills (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  supplier_name TEXT NOT NULL,
  bill_date DATE NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  remaining_amount DECIMAL(12,2) GENERATED ALWAYS AS (MAX(0, total_amount - paid_amount)) STORED,
  notes TEXT DEFAULT '',
  created_by TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS materials_prices (
  id TEXT PRIMARY KEY,
  material_name TEXT NOT NULL,
  thickness TEXT DEFAULT '',
  sheet_dimensions TEXT DEFAULT '',
  sheet_cost DECIMAL(12,2) NOT NULL DEFAULT 0,
  retail_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  wholesale_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  cutting_rate DECIMAL(12,2) NOT NULL DEFAULT 0,
  unit TEXT DEFAULT 'لوح',
  notes TEXT DEFAULT '',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  invoice_date DATE NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id),
  client_id TEXT NOT NULL REFERENCES clients(id),
  client_name TEXT NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  paid_amount DECIMAL(12,2) NOT NULL,
  remaining_amount DECIMAL(12,2) GENERATED ALWAYS AS (MAX(0, total_amount - paid_amount)) STORED,
  status TEXT NOT NULL CHECK(status IN ('مسددة', 'مدفوعة جزئياً', 'غير مسددة')),
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL REFERENCES orders(id),
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  amount DECIMAL(12,2) NOT NULL,
  paid_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_by TEXT NOT NULL,
  notes TEXT DEFAULT ''
);

CREATE VIEW IF NOT EXISTS v_clients_with_stats AS
SELECT
  c.*,
  COUNT(o.id) AS orders_count,
  COALESCE(SUM(o.total_sale), 0) AS total_sales,
  COALESCE(SUM(o.cost), 0) AS total_cost,
  COALESCE(SUM(o.profit), 0) AS total_profit,
  COALESCE(SUM(o.paid), 0) AS total_paid,
  COALESCE(SUM(o.remaining), 0) AS total_remaining,
  MAX(o.order_date) AS last_order_date
FROM clients c
LEFT JOIN orders o ON o.client_id = c.id
GROUP BY c.id;
`;

function computeInvoiceStatus(total: number, paid: number): InvoiceStatus {
  const rem = Math.max(0, Number((total - paid).toFixed(2)));
  if (rem <= 0) return 'مسددة';
  if (paid > 0) return 'مدفوعة جزئياً';
  return 'غير مسددة';
}

const DB_SCHEMA_VERSION = 2;

function createSeedDatabase(): DatabaseSnapshot {
  const today = todayISO();

  const employees: Employee[] = [
    { id: 'EMP-01', name: 'المدير', pin_code: '1234', role: 'admin', is_active: true, created_at: '2026-01-01T08:00:00Z' },
    { id: 'EMP-02', name: 'أحمد', pin_code: '1111', role: 'employee', is_active: true, created_at: '2026-01-05T09:00:00Z' },
    { id: 'EMP-03', name: 'سارة', pin_code: '2222', role: 'employee', is_active: true, created_at: '2026-01-10T09:30:00Z' },
  ];

  const clients: Client[] = [];
  const orders: Order[] = [];
  const invoices: Invoice[] = [];
  const payments: Payment[] = [];

  const materials_prices: MaterialPrice[] = [
    {
      id: 'MAT-0001',
      material_name: 'بلكسي أسود لامع',
      thickness: '3 مم',
      sheet_dimensions: '122×244 سم',
      sheet_cost: 210,
      retail_price: 420,
      wholesale_price: 340,
      cutting_rate: 45,
      unit: 'لوح',
      notes: 'مناسب للوحات البارزة والستاندات',
      updated_at: today,
    },
    {
      id: 'MAT-0002',
      material_name: 'بلكسي ذهبي مرآة',
      thickness: '2.5 مم',
      sheet_dimensions: '122×244 سم',
      sheet_cost: 290,
      retail_price: 560,
      wholesale_price: 460,
      cutting_rate: 55,
      unit: 'لوح',
      notes: 'قص من الوجه الخلفي لتفادي الخدوش',
      updated_at: today,
    },
    {
      id: 'MAT-0003',
      material_name: 'خشب MDF طبيعي',
      thickness: '6 مم',
      sheet_dimensions: '122×244 سم',
      sheet_cost: 85,
      retail_price: 195,
      wholesale_price: 150,
      cutting_rate: 30,
      unit: 'لوح',
      notes: 'علب هدايا وتقطيع زخارف أرابيسك',
      updated_at: today,
    },
    {
      id: 'MAT-0004',
      material_name: 'بلكسي شفاف صب',
      thickness: '4 مم',
      sheet_dimensions: '122×244 سم',
      sheet_cost: 240,
      retail_price: 470,
      wholesale_price: 380,
      cutting_rate: 45,
      unit: 'لوح',
      notes: 'دروع تكريم وحفر ليزر أبيض ناصع',
      updated_at: today,
    },
    {
      id: 'MAT-0005',
      material_name: 'خشب جوز ملبس فاخر',
      thickness: '4 مم',
      sheet_dimensions: '122×244 سم',
      sheet_cost: 165,
      retail_price: 350,
      wholesale_price: 280,
      cutting_rate: 40,
      unit: 'لوح',
      notes: 'مثالي للدروع والميداليات الفاخرة',
      updated_at: today,
    },
  ];

  const pricingItems: PricingItem[] = [
    {
      id: 'PRC-0001',
      name: 'بلكسي أسود لامع 3 مم',
      retailUsd: 0.05,
      wholesaleUsd: 0.035,
      isOutOfStock: false,
      notes: 'قص وحفر ليزر للوحات والستاندات',
      updated_at: today,
    },
    {
      id: 'PRC-0002',
      name: 'بلكسي شفاف صب 4 مم',
      retailUsd: 0.06,
      wholesaleUsd: 0.045,
      isOutOfStock: false,
      notes: 'دروع تكريم وحفر أبيض ناصع',
      updated_at: today,
    },
    {
      id: 'PRC-0003',
      name: 'خشب MDF طبيعي 6 مم',
      retailUsd: 0.025,
      wholesaleUsd: 0.018,
      isOutOfStock: false,
      notes: 'علب هدايا وزخارف أرابيسك',
      updated_at: today,
    },
    {
      id: 'PRC-0004',
      name: 'بلكسي ذهبي مرآة 2.5 مم',
      retailUsd: 0.08,
      wholesaleUsd: 0.06,
      isOutOfStock: true,
      notes: 'الكمية منتهية حالياً — بانتظار التوريد',
      updated_at: today,
    },
    {
      id: 'PRC-0005',
      name: 'خشب جوز ملبس فاخر 4 مم',
      retailUsd: 0.045,
      wholesaleUsd: 0.032,
      isOutOfStock: false,
      notes: 'مناسب للدروع والميداليات الفاخرة',
      updated_at: today,
    },
  ];

  return {
    version: DB_SCHEMA_VERSION,
    server_url: 'http://192.168.1.100:3000',
    counters: {
      client: 1,
      order: 1,
      invoice: 1,
      material: 6,
      employee: 4,
      payment: 1,
      expense: 1,
      pricing: 6,
      supplier: 1,
      supplier_bill: 1,
    },
    usdExchangeRate: 15000,
    hourlyRateUsd: 10,
    hourlyRateNote: 'للطلبات التي تعتمد على الوقت الطويل (حفر دقيق أو تشغيل مطوّل)، يُحتسب التسعير وفق تسعيرة الساعة الواحدة.',
    pricingItems,
    employees,
    clients,
    orders,
    materials_prices,
    invoices,
    payments,
    expenses: [],
    suppliers: [],
    supplier_bills: [],
    offline_queue: [],
  };
}

class CRMStore {
  private db: DatabaseSnapshot = createSeedDatabase();
  private listeners = new Set<() => void>();
  private forcedLogoutListeners = new Set<(reason: string) => void>();
  private hasLocalMutation = false;

  // Admin online state (local Electron server / remote cloud / local browser mode)
  public adminOnline = !isElectronApp();
  // Employee connection ALWAYS starts false until a real server health check or WebSocket confirms live connection.
  public employeeOnline = false;
  public lastSyncAt = nowISO();

  // Desktop Electron & Remote Cloud state
  public desktopServerInfo: DesktopServerInfo | null = null;
  public connectedEmployees: ConnectedEmployee[] = [];
  public publicEmployees: PublicEmployeeInfo[] = [];
  public loginServerStatus: 'idle' | 'checking' | 'online' | 'offline' = 'idle';
  public loginServerError = '';
  public verifiedEmployeeServerUrl = '';

  // Employee Remote Cloud / Local LAN Mode configuration (matches Admin's modern Cloud system)
  public employeeSyncMode: AdminSyncMode = 'remote';
  public employeeRemoteUrl = '';
  public employeeLocalUrl = 'http://127.0.0.1:3000';

  // Admin Remote Cloud Mode configuration (works in both Electron Admin and Web Admin)
  public adminSyncMode: AdminSyncMode = 'local';
  public adminRemoteUrl = '';
  public adminRemoteStatus: 'idle' | 'connecting' | 'online' | 'offline' = 'idle';
  public adminRemoteError = '';

  private employeeSession: { employee: Employee; token: string } | null = null;
  private adminSocketClient: RealtimeSocketClient | null = null;
  private employeeSocketClient: RealtimeSocketClient | null = null;
  private adminPushInFlight = false;
  private adminPushQueued = false;
  private flushingRemoteQueue = false;
  private loginHealthTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (!isElectronApp() && !isStandaloneEmployeeMode()) {
      onBroadcastSync((msg) => {
        if (this.isAdminRemoteActive()) return;
        if (msg && typeof msg === 'object' && (msg as { type?: string }).type === 'DB_SYNC') {
          const incoming = (msg as { snapshot?: DatabaseSnapshot }).snapshot;
          if (incoming && Array.isArray(incoming.clients)) {
            this.applyIncomingSnapshot(incoming, false);
          }
        }
      });
      registerAutoSave(() => this.db);
    }
  }

  public isAdminRemoteActive(): boolean {
    return !isStandaloneEmployeeMode() && this.adminSyncMode === 'remote' && Boolean(this.adminRemoteUrl.trim());
  }

  private getActiveAdminServerUrl(): string | null {
    if (this.isAdminRemoteActive()) {
      const v = validateServerUrl(this.adminRemoteUrl);
      return v.ok && v.url ? v.url : null;
    }
    if (isElectronAdmin() && this.desktopServerInfo?.running && this.desktopServerInfo.localUrl) {
      return this.desktopServerInfo.localUrl;
    }
    return null;
  }

  private applyIncomingSnapshot(incoming: DatabaseSnapshot, preserveLocalQueue: boolean): void {
    const seed = createSeedDatabase();
    const preservedQueue = preserveLocalQueue ? this.db.offline_queue : Array.isArray(incoming.offline_queue) ? incoming.offline_queue : [];
    const preservedServerUrl = isStandaloneEmployeeMode()
      ? this.db.server_url
      : this.isAdminRemoteActive()
      ? normalizeServerUrl(this.adminRemoteUrl)
      : incoming.server_url || seed.server_url;

    this.db = {
      ...incoming,
      version: DB_SCHEMA_VERSION,
      server_url: preservedServerUrl,
      expenses: Array.isArray(incoming.expenses) ? incoming.expenses : [],
      suppliers: Array.isArray(incoming.suppliers) ? incoming.suppliers : [],
      supplier_bills: Array.isArray(incoming.supplier_bills) ? incoming.supplier_bills : [],
      usdExchangeRate:
        typeof incoming.usdExchangeRate === 'number' && Number.isFinite(incoming.usdExchangeRate) && incoming.usdExchangeRate > 0
          ? incoming.usdExchangeRate
          : seed.usdExchangeRate,
      hourlyRateUsd:
        typeof incoming.hourlyRateUsd === 'number' && Number.isFinite(incoming.hourlyRateUsd) && incoming.hourlyRateUsd >= 0
          ? incoming.hourlyRateUsd
          : seed.hourlyRateUsd,
      hourlyRateNote:
        typeof incoming.hourlyRateNote === 'string' ? incoming.hourlyRateNote : seed.hourlyRateNote,
      pricingItems: Array.isArray(incoming.pricingItems) ? incoming.pricingItems : seed.pricingItems,
      counters: {
        ...seed.counters,
        ...(incoming.counters || {}),
      },
      offline_queue: preservedQueue,
    };
    this.lastSyncAt = nowISO();

    // Enforce active employee check whenever a synced snapshot arrives
    if (this.employeeSession) {
      const currentEmp = this.db.employees.find((e) => e.id === this.employeeSession?.employee.id);
      if (!currentEmp) {
        this.handleForcedLogout('تم حذف حسابك من قبل الإدارة');
        return;
      }
      if (!currentEmp.is_active) {
        this.handleForcedLogout('تم إيقاف حسابك من قبل الإدارة');
        return;
      }
      this.employeeSession.employee = { ...this.employeeSession.employee, name: currentEmp.name, role: currentEmp.role };
    }

    if (this.isAdminRemoteActive()) {
      saveDatabaseSnapshot(this.db);
    }

    this.notify(false);
  }

  private ensureAdminSocketClient(): RealtimeSocketClient {
    if (!this.adminSocketClient) {
      this.adminSocketClient = new RealtimeSocketClient({
        onOpen: () => {
          this.adminOnline = true;
          this.lastSyncAt = nowISO();
          if (this.isAdminRemoteActive()) {
            this.adminRemoteStatus = 'online';
            this.adminRemoteError = '';
          }
          this.notify(false);
        },
        onClose: () => {
          let changed = false;
          if (this.adminOnline) {
            this.adminOnline = false;
            changed = true;
          }
          if (this.isAdminRemoteActive() && this.adminRemoteStatus !== 'offline') {
            this.adminRemoteStatus = 'offline';
            changed = true;
          }
          if (changed) {
            this.notify(false);
          }
        },
        onDbSync: (snapshot) => {
          this.applyIncomingSnapshot(snapshot, false);
        },
        onClientsStatus: (connectedEmployees) => {
          this.connectedEmployees = connectedEmployees;
          if (this.desktopServerInfo && !this.isAdminRemoteActive()) {
            this.desktopServerInfo = { ...this.desktopServerInfo, connectedEmployees };
          }
          this.notify(false);
        },
        onForceLogout: () => {
          // Admin socket does not receive employee force logout
        },
        onAuthError: (reason) => {
          if (this.isAdminRemoteActive()) {
            this.adminRemoteStatus = 'offline';
            this.adminRemoteError = reason || 'غير مصرح بالاتصال كإدارة بهذا الخادم';
            this.adminOnline = false;
            this.notify(false);
          }
        },
      });
    }
    return this.adminSocketClient;
  }

  private ensureEmployeeSocketClient(): RealtimeSocketClient {
    if (!this.employeeSocketClient) {
      this.employeeSocketClient = new RealtimeSocketClient({
        onOpen: () => {
          this.employeeOnline = true;
          this.lastSyncAt = nowISO();
          this.notify(false);
          if (this.db.offline_queue.length > 0) {
            void this.flushOfflineQueueRemote();
          }
        },
        onClose: () => {
          if (this.employeeOnline) {
            this.employeeOnline = false;
            this.notify(false);
          }
        },
        onDbSync: (snapshot) => {
          this.applyIncomingSnapshot(snapshot, true);
        },
        onClientsStatus: () => {
          // Employee client does not track admin connectedEmployees list
        },
        onForceLogout: (reason) => {
          this.handleForcedLogout(reason);
        },
        onAuthError: (reason) => {
          this.handleForcedLogout(reason);
        },
      });
    }
    return this.employeeSocketClient;
  }

  private handleForcedLogout(reason: string): void {
    this.employeeSession = null;
    this.employeeSocketClient?.disconnect();
    this.employeeOnline = false;
    this.forcedLogoutListeners.forEach((fn) => fn(reason));
    this.notify(false);
    void this.checkEmployeeServerConnection(this.db.server_url, true);
  }

  public onForcedLogout(fn: (reason: string) => void): () => void {
    this.forcedLogoutListeners.add(fn);
    return () => this.forcedLogoutListeners.delete(fn);
  }

  public getEmployeeSession(): { employee: Employee; token: string } | null {
    return this.employeeSession;
  }

  public async hydrate(): Promise<void> {
    if (isStandaloneEmployeeMode()) {
      await this.hydrateEmployeeClient();
      return;
    }

    // Load saved Admin Remote Cloud configuration (applies to both Electron Admin and Web Admin)
    const [savedRemoteCfg, savedEmpCfg] = await Promise.all([
      loadAdminRemoteConfig(),
      loadEmployeeServerConfig(),
    ]);
    if (savedRemoteCfg) {
      this.adminSyncMode = savedRemoteCfg.mode;
      this.adminRemoteUrl = savedRemoteCfg.remoteUrl;
    }
    if (savedEmpCfg) {
      this.employeeSyncMode = savedEmpCfg.mode;
      this.employeeRemoteUrl = savedEmpCfg.remoteUrl;
      this.employeeLocalUrl = savedEmpCfg.localUrl || 'http://127.0.0.1:3000';
    }

    if (isElectronAdmin()) {
      await this.hydrateElectronAdmin();
      return;
    }

    // Browser / Pillowfort preview local storage mode (also serves as offline cache for Web Remote Mode)
    const loaded = await loadDatabaseSnapshot();
    if (loaded && !this.hasLocalMutation) {
      // Upgrade from legacy v1 pre-populated demo snapshots to clean v2 empty state starting at 0001
      if ((loaded.version ?? 1) < DB_SCHEMA_VERSION) {
        saveDatabaseSnapshot(this.db);
      } else {
        const seed = createSeedDatabase();
        const counters = {
          ...seed.counters,
          ...(loaded.counters && typeof loaded.counters === 'object' ? loaded.counters : {}),
        };

        const employees =
          Array.isArray(loaded.employees) && loaded.employees.length > 0
            ? loaded.employees
            : seed.employees;
        const materials =
          Array.isArray(loaded.materials_prices) && loaded.materials_prices.length > 0
            ? loaded.materials_prices
            : seed.materials_prices;
        const pricingItems = Array.isArray(loaded.pricingItems) ? loaded.pricingItems : seed.pricingItems;
        const usdExchangeRate =
          typeof loaded.usdExchangeRate === 'number' && Number.isFinite(loaded.usdExchangeRate) && loaded.usdExchangeRate > 0
            ? loaded.usdExchangeRate
            : seed.usdExchangeRate;
        const hourlyRateUsd =
          typeof loaded.hourlyRateUsd === 'number' && Number.isFinite(loaded.hourlyRateUsd) && loaded.hourlyRateUsd >= 0
            ? loaded.hourlyRateUsd
            : seed.hourlyRateUsd;
        const hourlyRateNote =
          typeof loaded.hourlyRateNote === 'string' ? loaded.hourlyRateNote : seed.hourlyRateNote;

        const savedUrlCheck = typeof loaded.server_url === 'string' ? validateServerUrl(loaded.server_url) : { ok: false };
        this.db = {
          version: DB_SCHEMA_VERSION,
          server_url: savedUrlCheck.ok && savedUrlCheck.url ? savedUrlCheck.url : seed.server_url,
          counters,
          usdExchangeRate,
          hourlyRateUsd,
          hourlyRateNote,
          pricingItems,
          employees,
          clients: Array.isArray(loaded.clients) ? loaded.clients : [],
          orders: Array.isArray(loaded.orders) ? loaded.orders : [],
          materials_prices: materials,
          invoices: Array.isArray(loaded.invoices) ? loaded.invoices : [],
          payments: Array.isArray(loaded.payments) ? loaded.payments : [],
          expenses: Array.isArray(loaded.expenses) ? loaded.expenses : [],
          suppliers: Array.isArray(loaded.suppliers) ? loaded.suppliers : [],
          supplier_bills: Array.isArray(loaded.supplier_bills) ? loaded.supplier_bills : [],
          offline_queue: Array.isArray(loaded.offline_queue) ? loaded.offline_queue : [],
        };
      }
      this.notify(false);
    }

    if (this.isAdminRemoteActive()) {
      await this.connectAdminRemote(this.adminRemoteUrl);
    }
  }

  private async hydrateElectronAdmin(): Promise<void> {
    try {
      const info = (await window.desktopApp?.getServerInfo?.()) || null;
      this.desktopServerInfo = info;

      if (this.isAdminRemoteActive()) {
        await this.connectAdminRemote(this.adminRemoteUrl);
        return;
      }

      if (!info || !info.running || !info.localUrl) {
        this.adminOnline = false;
        this.notify(false);
        return;
      }

      const res = await fetchAdminSnapshot(info.localUrl);
      if (res.ok && res.snapshot) {
        this.connectedEmployees = res.connectedEmployees || [];
        this.applyIncomingSnapshot(res.snapshot, false);
        if (
          info.lanUrls.length > 0 &&
          (!this.db.server_url || this.db.server_url === 'http://192.168.1.100:3000')
        ) {
          this.db.server_url = info.lanUrls[0];
        }
      }

      const wsUrl = toWsUrl(info.localUrl, 'role=admin');
      this.ensureAdminSocketClient().connect(wsUrl);
      this.notify(false);
    } catch {
      this.adminOnline = false;
      this.notify(false);
    }
  }

  public async connectAdminRemote(remoteUrl: string): Promise<{ ok: boolean; error?: string }> {
    const v = validateServerUrl(remoteUrl);
    if (!v.ok || !v.url) {
      this.adminRemoteStatus = 'offline';
      this.adminRemoteError = v.error || 'رابط الخادم السحابي غير صالح';
      this.adminOnline = false;
      this.notify(false);
      return { ok: false, error: this.adminRemoteError };
    }

    const cleanUrl = v.url;
    this.adminRemoteUrl = cleanUrl;
    this.adminRemoteStatus = 'connecting';
    this.adminRemoteError = '';
    this.db.server_url = cleanUrl;
    this.notify(false);

    const res = await fetchAdminSnapshot(cleanUrl);
    if (res.ok && res.snapshot) {
      this.connectedEmployees = res.connectedEmployees || [];
      this.applyIncomingSnapshot(res.snapshot, false);
      this.db.server_url = cleanUrl;
      this.adminRemoteStatus = 'online';
      this.adminRemoteError = '';
      this.adminOnline = true;
    } else {
      this.adminRemoteStatus = 'offline';
      this.adminRemoteError = res.error || 'تعذر الاتصال بالخادم السحابي، تأكد من الرابط أو الاتصال بالإنترنت';
      this.adminOnline = false;
    }

    const wsUrl = toWsUrl(cleanUrl, 'role=admin');
    this.ensureAdminSocketClient().connect(wsUrl);
    this.notify(false);

    return res.ok ? { ok: true } : { ok: false, error: this.adminRemoteError };
  }

  public async testRemoteServerConnection(remoteUrl: string): Promise<{
    ok: boolean;
    info?: DesktopServerInfo;
    error?: string;
  }> {
    return checkServerHealth(remoteUrl);
  }

  public async setAdminRemoteConfig(config: AdminRemoteConfig): Promise<{ ok: boolean; error?: string }> {
    const nextMode: AdminSyncMode = config.mode === 'remote' ? 'remote' : 'local';
    let nextUrl = '';

    if (nextMode === 'remote') {
      const v = validateServerUrl(config.remoteUrl);
      if (!v.ok || !v.url) {
        return { ok: false, error: v.error || 'يرجى إدخال رابط خادم سحابي صالح يبدأ بـ http:// أو https://' };
      }
      nextUrl = v.url;
    } else if (config.remoteUrl.trim()) {
      const v = validateServerUrl(config.remoteUrl);
      nextUrl = v.ok && v.url ? v.url : '';
    }

    this.adminSyncMode = nextMode;
    this.adminRemoteUrl = nextUrl;
    saveAdminRemoteConfig({ mode: nextMode, remoteUrl: nextUrl });

    if (nextMode === 'remote') {
      return this.connectAdminRemote(nextUrl);
    }

    // Switching back to Local Mode
    this.adminRemoteStatus = 'idle';
    this.adminRemoteError = '';
    this.adminSocketClient?.disconnect();

    if (isElectronAdmin()) {
      await this.hydrateElectronAdmin();
    } else {
      this.connectedEmployees = [];
      this.adminOnline = true;
      this.notify(false);
    }
    return { ok: true };
  }

  public async pushLocalDataToRemote(): Promise<{ ok: boolean; error?: string }> {
    if (!this.isAdminRemoteActive()) {
      return { ok: false, error: 'الوضع السحابي غير مفعّل حالياً' };
    }
    const v = validateServerUrl(this.adminRemoteUrl);
    if (!v.ok || !v.url) {
      return { ok: false, error: v.error || 'رابط الخادم السحابي غير صالح' };
    }
    const res = await pushAdminSnapshot(v.url, this.db);
    if (res.ok) {
      if (Array.isArray(res.connectedEmployees)) {
        this.connectedEmployees = res.connectedEmployees;
      }
      this.adminRemoteStatus = 'online';
      this.adminRemoteError = '';
      this.adminOnline = true;
      this.lastSyncAt = nowISO();
      this.notify(false);
      return { ok: true };
    }
    return { ok: false, error: res.error || 'تعذر رفع البيانات إلى الخادم السحابي' };
  }

  private persistEmployeeServerConfig(): void {
    saveEmployeeServerConfig({
      mode: this.employeeSyncMode,
      remoteUrl: this.employeeRemoteUrl,
      localUrl: this.employeeLocalUrl,
    });
  }

  public setEmployeeSyncMode(mode: AdminSyncMode): void {
    const nextMode: AdminSyncMode = mode === 'local' ? 'local' : 'remote';
    this.employeeSyncMode = nextMode;
    this.db.server_url = nextMode === 'remote' ? this.employeeRemoteUrl : this.employeeLocalUrl;
    this.loginServerStatus = 'idle';
    this.loginServerError = '';
    this.publicEmployees = [];
    this.verifiedEmployeeServerUrl = '';
    if (!this.employeeSession) {
      this.employeeOnline = false;
    }
    this.persistEmployeeServerConfig();
    this.notify(false);
  }

  public saveEmployeeServerUrl(url: string): void {
    const clean = normalizeServerUrl(url);
    if (!clean) return;
    if (/^https:\/\//i.test(clean)) {
      this.employeeSyncMode = 'remote';
      this.employeeRemoteUrl = clean;
    } else if (this.employeeSyncMode === 'remote') {
      this.employeeRemoteUrl = clean;
    } else {
      this.employeeLocalUrl = clean;
    }
    this.db.server_url = clean;
    this.persistEmployeeServerConfig();
  }

  private async hydrateEmployeeClient(): Promise<void> {
    this.employeeOnline = false;
    this.loginServerStatus = 'idle';
    this.loginServerError = '';
    this.publicEmployees = [];
    this.verifiedEmployeeServerUrl = '';

    const [savedCfg, loaded] = await Promise.all([
      loadEmployeeServerConfig(),
      loadDatabaseSnapshot(),
    ]);

    if (loaded && Array.isArray(loaded.offline_queue)) {
      this.db.offline_queue = loaded.offline_queue;
    }

    if (savedCfg) {
      this.employeeSyncMode = savedCfg.mode;
      this.employeeRemoteUrl = savedCfg.remoteUrl;
      this.employeeLocalUrl = savedCfg.localUrl || 'http://127.0.0.1:3000';
    } else if (loaded && typeof loaded.server_url === 'string' && loaded.server_url.trim()) {
      const v = validateServerUrl(loaded.server_url);
      if (v.ok && v.url) {
        if (/^https:\/\//i.test(v.url)) {
          this.employeeSyncMode = 'remote';
          this.employeeRemoteUrl = v.url;
        } else {
          this.employeeSyncMode = 'local';
          this.employeeLocalUrl = v.url;
        }
      }
    } else {
      // Default to modern Cloud mode with clean prompt until user enters their cloud URL
      this.employeeSyncMode = 'remote';
      this.employeeRemoteUrl = '';
      this.employeeLocalUrl = 'http://127.0.0.1:3000';
    }

    const activeUrl =
      this.employeeSyncMode === 'remote' ? this.employeeRemoteUrl : this.employeeLocalUrl;
    this.db.server_url = activeUrl;

    if (activeUrl.trim()) {
      this.loginServerStatus = 'checking';
      this.notify(false);
      await this.checkEmployeeServerConnection(activeUrl);
    } else {
      this.notify(false);
    }
    this.startLoginHealthPolling();
  }

  private startLoginHealthPolling(): void {
    if (this.loginHealthTimer || !isStandaloneEmployeeMode()) return;
    this.loginHealthTimer = setInterval(() => {
      if (!this.employeeSession && this.verifiedEmployeeServerUrl) {
        void this.checkEmployeeServerConnection(this.verifiedEmployeeServerUrl, true);
      }
    }, 15000);
  }

  public invalidateEmployeeServerConnectionSilent(errorMsg = ''): void {
    this.loginServerStatus = 'offline';
    this.loginServerError = errorMsg;
    this.publicEmployees = [];
    this.verifiedEmployeeServerUrl = '';
    if (!this.employeeSession) {
      this.employeeOnline = false;
    }
  }

  public invalidateEmployeeServerConnection(errorMsg = ''): void {
    this.invalidateEmployeeServerConnectionSilent(errorMsg);
    this.notify(false);
  }

  public async checkEmployeeServerConnection(serverUrl?: string, silent = false): Promise<boolean> {
    const rawUrl = (serverUrl !== undefined ? serverUrl : this.db.server_url).trim();
    const validation = validateServerUrl(rawUrl);

    if (!validation.ok || !validation.url) {
      const nextErr = validation.error || 'رابط الخادم غير صالح — يجب أن يبدأ بـ http:// أو https://';
      const changed =
        this.loginServerStatus !== 'offline' ||
        this.loginServerError !== nextErr ||
        this.verifiedEmployeeServerUrl !== '';
      this.loginServerStatus = 'offline';
      this.loginServerError = nextErr;
      this.publicEmployees = [];
      this.verifiedEmployeeServerUrl = '';
      if (!this.employeeSession) {
        this.employeeOnline = false;
      }
      if (!silent || changed) {
        this.notify(false);
      }
      return false;
    }

    const targetUrl = validation.url;
    if (!silent) {
      this.loginServerStatus = 'checking';
      this.loginServerError = '';
      this.notify(false);
    }

    const health = await checkServerHealth(targetUrl);
    if (!health.ok) {
      const nextErr = health.error || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت';
      const changed =
        this.loginServerStatus !== 'offline' ||
        this.loginServerError !== nextErr ||
        this.verifiedEmployeeServerUrl !== '';
      this.loginServerStatus = 'offline';
      this.loginServerError = nextErr;
      this.publicEmployees = [];
      this.verifiedEmployeeServerUrl = '';
      if (!this.employeeSession) {
        this.employeeOnline = false;
      }
      if (!silent || changed) {
        this.notify(false);
      }
      return false;
    }

    const empRes = await fetchPublicEmployees(targetUrl);
    if (!empRes.ok) {
      const nextErr = empRes.error || 'تعذر جلب قائمة الموظفين من الخادم';
      const changed =
        this.loginServerStatus !== 'offline' ||
        this.loginServerError !== nextErr ||
        this.verifiedEmployeeServerUrl !== '';
      this.loginServerStatus = 'offline';
      this.loginServerError = nextErr;
      this.publicEmployees = [];
      this.verifiedEmployeeServerUrl = '';
      if (!this.employeeSession) {
        this.employeeOnline = false;
      }
      if (!silent || changed) {
        this.notify(false);
      }
      return false;
    }

    const prevSig = JSON.stringify(this.publicEmployees);
    const nextSig = JSON.stringify(empRes.employees);
    const changed =
      this.loginServerStatus !== 'online' ||
      this.verifiedEmployeeServerUrl !== targetUrl ||
      this.loginServerError !== '' ||
      prevSig !== nextSig;

    this.db.server_url = targetUrl;
    if (/^https:\/\//i.test(targetUrl)) {
      this.employeeSyncMode = 'remote';
      this.employeeRemoteUrl = targetUrl;
    } else if (this.employeeSyncMode === 'remote') {
      this.employeeRemoteUrl = targetUrl;
    } else {
      this.employeeLocalUrl = targetUrl;
    }
    this.verifiedEmployeeServerUrl = targetUrl;
    this.loginServerStatus = 'online';
    this.loginServerError = '';
    this.publicEmployees = empRes.employees;
    if (!this.employeeSession) {
      this.employeeOnline = true;
    }
    this.persistEmployeeServerConfig();
    saveDatabaseSnapshot(this.db);

    // Crucial: during silent background polling, never re-render if nothing changed
    // so we never wipe out the employee's PIN input or reset their dropdown selection!
    if (!silent || changed) {
      this.notify(false);
    }
    return true;
  }

  public async authenticateEmployee(input: {
    serverUrl: string;
    employeeId: string;
    pinCode: string;
  }): Promise<{ ok: boolean; employee?: Employee; error?: string; code?: string }> {
    const cleanPin = normalizeDigits(input.pinCode).trim();
    const validation = validateServerUrl(input.serverUrl || '');

    if (!validation.ok || !validation.url) {
      this.employeeOnline = false;
      this.loginServerStatus = 'offline';
      this.loginServerError = validation.error || 'رابط الخادم غير صالح — يجب أن يبدأ بـ http:// أو https://';
      this.publicEmployees = [];
      this.verifiedEmployeeServerUrl = '';
      this.notify(false);
      return { ok: false, error: this.loginServerError };
    }

    if (!input.employeeId) {
      return { ok: false, error: 'يرجى الاتصال بالخادم واختيار اسم الموظف أولاً' };
    }

    if (!cleanPin) {
      return { ok: false, error: 'يرجى إدخال رمز الدخول PIN' };
    }

    const cleanUrl = validation.url;

    // Verify server health first if this URL was not just verified
    if (cleanUrl !== this.verifiedEmployeeServerUrl || this.loginServerStatus !== 'online') {
      const health = await checkServerHealth(cleanUrl);
      if (!health.ok) {
        this.employeeOnline = false;
        this.loginServerStatus = 'offline';
        this.loginServerError = health.error || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت';
        this.publicEmployees = [];
        this.verifiedEmployeeServerUrl = '';
        this.notify(false);
        return { ok: false, error: this.loginServerError };
      }
    }

    const res = await loginEmployeeRemote(cleanUrl, input.employeeId, cleanPin);
    if (!res.ok || !res.employee || !res.token) {
      if (res.networkError) {
        this.employeeOnline = false;
        this.loginServerStatus = 'offline';
        this.loginServerError = res.error || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت';
        this.verifiedEmployeeServerUrl = '';
        this.notify(false);
      }
      return { ok: false, error: res.error || 'فشل تسجيل الدخول', code: res.code };
    }

    this.saveEmployeeServerUrl(cleanUrl);
    this.verifiedEmployeeServerUrl = cleanUrl;
    this.employeeSession = { employee: res.employee, token: res.token };
    if (res.snapshot) {
      this.applyIncomingSnapshot(res.snapshot, true);
    }
    saveDatabaseSnapshot(this.db);

    const wsUrl = toWsUrl(
      cleanUrl,
      `role=employee&employeeId=${encodeURIComponent(res.employee.id)}&token=${encodeURIComponent(res.token)}`
    );
    this.ensureEmployeeSocketClient().connect(wsUrl);
    this.employeeOnline = true;
    this.loginServerStatus = 'online';
    this.loginServerError = '';
    this.notify(false);
    return { ok: true, employee: res.employee };
  }

  public logoutEmployee(): void {
    const sess = this.employeeSession;
    this.employeeSession = null;
    this.employeeSocketClient?.disconnect();
    this.employeeOnline = false;
    if (sess?.token && this.db.server_url) {
      void logoutEmployeeRemote(this.db.server_url, sess.token);
    }
    void this.checkEmployeeServerConnection(this.db.server_url, true);
    this.notify(false);
  }

  public async createClientForEmployee(input: {
    name: string;
    phone: string;
    tier: ClientTier;
    followup_priority?: FollowupPriority;
    notes: string;
    created_by: string;
    created_by_id: string;
  }): Promise<{ ok: boolean; client?: Client; queued?: boolean; duplicate?: Client; error?: string }> {
    const trimmed = input.name.trim();
    if (!trimmed) return { ok: false, error: 'يرجى إدخال اسم العميل' };

    const dup = this.findDuplicateClient(trimmed);
    if (dup) return { ok: false, duplicate: dup, error: 'العميل مسجل مسبقاً في قاعدة البيانات' };

    const queueLocally = (): { ok: boolean; queued: boolean } => {
      const qItem: OfflineQueueItem = {
        queue_id: `Q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: 'create_client',
        created_at: nowISO(),
        employee_id: input.created_by_id,
        employee_name: input.created_by,
        payload: {
          name: trimmed,
          phone: input.phone.trim(),
          tier: input.tier || 'مفرق',
          followup_priority: input.followup_priority || 'عادية',
          notes: input.notes.trim(),
        },
      };
      this.db.offline_queue.push(qItem);
      saveDatabaseSnapshot(this.db);
      this.notify(false);
      return { ok: true, queued: true };
    };

    if (!this.employeeOnline || !this.employeeSession) {
      return queueLocally();
    }

    const res = await createClientRemote(
      this.db.server_url,
      this.employeeSession.employee.id,
      this.employeeSession.token,
      {
        name: trimmed,
        phone: input.phone.trim(),
        tier: input.tier || 'مفرق',
        followup_priority: input.followup_priority || 'عادية',
        notes: input.notes.trim(),
      }
    );

    if (res.code === 'EMPLOYEE_DISABLED' || res.code === 'SESSION_EXPIRED' || res.status === 403 || res.status === 401) {
      this.handleForcedLogout(res.error || 'تم إيقاف حسابك من قبل الإدارة');
      return { ok: false, error: res.error || 'تم إيقاف حسابك من قبل الإدارة' };
    }

    if (res.networkError) {
      this.employeeOnline = false;
      return queueLocally();
    }

    if (!res.ok) {
      return { ok: false, duplicate: res.duplicate, error: res.error || 'تعذر حفظ العميل على الخادم' };
    }

    if (res.snapshot) {
      this.applyIncomingSnapshot(res.snapshot, true);
    }
    return { ok: true, client: res.client };
  }

  public async createOrderForEmployee(input: {
    client_id: string;
    order_date?: string;
    total_sale: number;
    paid: number | null;
    photo_path: string;
    notes: string;
    created_by: string;
    created_by_id: string;
  }): Promise<{ ok: boolean; order?: Order; invoice?: Invoice; queued?: boolean; error?: string }> {
    const client = this.db.clients.find((c) => c.id === input.client_id);
    if (!client) return { ok: false, error: 'يرجى اختيار عميل مسجل' };
    if (!Number.isFinite(input.total_sale) || input.total_sale <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة المبيع كامل بشكل صحيح' };
    }

    const total_sale = Number(input.total_sale.toFixed(2));
    const paid =
      input.paid === null || !Number.isFinite(input.paid)
        ? total_sale
        : Math.max(0, Math.min(total_sale, Number(input.paid.toFixed(2))));

    const queueLocally = (): { ok: boolean; queued: boolean } => {
      const qItem: OfflineQueueItem = {
        queue_id: `Q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: 'create_order',
        created_at: nowISO(),
        employee_id: input.created_by_id,
        employee_name: input.created_by,
        payload: {
          client_id: client.id,
          client_name: client.name,
          order_date: input.order_date || todayISO(),
          cost: 0,
          needsCost: true,
          total_sale,
          paid,
          photo_path: input.photo_path || '',
          notes: input.notes.trim(),
        },
      };
      this.db.offline_queue.push(qItem);
      saveDatabaseSnapshot(this.db);
      this.notify(false);
      return { ok: true, queued: true };
    };

    if (!this.employeeOnline || !this.employeeSession) {
      return queueLocally();
    }

    const res = await createOrderRemote(
      this.db.server_url,
      this.employeeSession.employee.id,
      this.employeeSession.token,
      {
        client_id: client.id,
        order_date: input.order_date || todayISO(),
        total_sale,
        paid,
        photo_path: input.photo_path || '',
        notes: input.notes.trim(),
      }
    );

    if (res.code === 'EMPLOYEE_DISABLED' || res.code === 'SESSION_EXPIRED' || res.status === 403 || res.status === 401) {
      this.handleForcedLogout(res.error || 'تم إيقاف حسابك من قبل الإدارة');
      return { ok: false, error: res.error || 'تم إيقاف حسابك من قبل الإدارة' };
    }

    if (res.networkError) {
      this.employeeOnline = false;
      return queueLocally();
    }

    if (!res.ok) {
      return { ok: false, error: res.error || 'تعذر حفظ الطلب على الخادم' };
    }

    if (res.snapshot) {
      this.applyIncomingSnapshot(res.snapshot, true);
    }
    return { ok: true, order: res.order, invoice: res.invoice };
  }

  public async flushOfflineQueueRemote(): Promise<number> {
    if (!this.employeeOnline || !this.employeeSession) return 0;
    if (this.flushingRemoteQueue || this.db.offline_queue.length === 0) return 0;

    this.flushingRemoteQueue = true;
    const items = [...this.db.offline_queue];
    try {
      const res = await syncOfflineQueueRemote(
        this.db.server_url,
        this.employeeSession.employee.id,
        this.employeeSession.token,
        items
      );

      if (res.code === 'EMPLOYEE_DISABLED' || res.code === 'SESSION_EXPIRED' || res.status === 403 || res.status === 401) {
        this.handleForcedLogout(res.error || 'تم إيقاف حسابك من قبل الإدارة');
        return 0;
      }

      if (res.ok) {
        this.db.offline_queue = [];
        saveDatabaseSnapshot(this.db);
        if (res.snapshot) {
          this.applyIncomingSnapshot(res.snapshot, true);
        } else {
          this.notify(false);
        }
        return res.syncedCount || items.length;
      }
      return 0;
    } finally {
      this.flushingRemoteQueue = false;
    }
  }

  private scheduleAdminServerPush(): void {
    const targetUrl = this.getActiveAdminServerUrl();
    if (!targetUrl) return;
    if (this.adminPushInFlight) {
      this.adminPushQueued = true;
      return;
    }
    this.adminPushInFlight = true;
    void pushAdminSnapshot(targetUrl, this.db)
      .then((res) => {
        if (res.ok) {
          if (Array.isArray(res.connectedEmployees)) {
            this.connectedEmployees = res.connectedEmployees;
            if (this.desktopServerInfo && !this.isAdminRemoteActive()) {
              this.desktopServerInfo = { ...this.desktopServerInfo, connectedEmployees: res.connectedEmployees };
            }
          }
          if (this.isAdminRemoteActive()) {
            this.adminRemoteStatus = 'online';
            this.adminRemoteError = '';
            this.adminOnline = true;
          }
        } else if (this.isAdminRemoteActive()) {
          this.adminRemoteStatus = 'offline';
          this.adminRemoteError = res.error || 'تعذر حفظ التغييرات على الخادم السحابي';
          this.adminOnline = false;
          this.notify(false);
        }
      })
      .finally(() => {
        this.adminPushInFlight = false;
        if (this.adminPushQueued) {
          this.adminPushQueued = false;
          this.scheduleAdminServerPush();
        }
      });
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private persistAndNotify(broadcast = true, shouldNotify = true, skipAdminPush = false): void {
    this.hasLocalMutation = true;
    this.lastSyncAt = nowISO();

    if (this.isAdminRemoteActive()) {
      saveDatabaseSnapshot(this.db);
      if (!skipAdminPush) this.scheduleAdminServerPush();
    } else if (isElectronAdmin()) {
      if (!skipAdminPush) this.scheduleAdminServerPush();
    } else if (isStandaloneEmployeeMode()) {
      saveDatabaseSnapshot(this.db);
    } else {
      saveDatabaseSnapshot(this.db);
      if (broadcast) {
        broadcastSync({ type: 'DB_SYNC', snapshot: this.db });
      }
      // Enforce forced logout if Admin deactivated or deleted currently logged-in employee
      if (this.employeeSession) {
        const currentEmp = this.db.employees.find((e) => e.id === this.employeeSession?.employee.id);
        if (!currentEmp) {
          this.handleForcedLogout('تم حذف حسابك من قبل الإدارة');
          return;
        }
        if (!currentEmp.is_active) {
          this.handleForcedLogout('تم إيقاف حسابك من قبل الإدارة');
          return;
        }
      }
    }

    if (shouldNotify) {
      this.notify(false);
    }
  }

  private notify(_broadcast: boolean): void {
    this.listeners.forEach((fn) => fn());
  }

  public getSnapshot(): DatabaseSnapshot {
    return this.db;
  }

  public getNextClientId(): string {
    return `c-${String(this.db.counters.client).padStart(4, '0')}`;
  }

  public getNextOrderId(): string {
    return `ORD-${String(this.db.counters.order).padStart(4, '0')}`;
  }

  public getNextInvoiceId(): string {
    return `INV-${String(this.db.counters.invoice).padStart(4, '0')}`;
  }

  public getNextMaterialId(): string {
    return `MAT-${String(this.db.counters.material).padStart(4, '0')}`;
  }

  public getNextEmployeeId(): string {
    return `EMP-${String(this.db.counters.employee).padStart(2, '0')}`;
  }

  public getNextExpenseId(): string {
    return `EXP-${String(this.db.counters.expense || 1).padStart(4, '0')}`;
  }

  public getNextPricingId(): string {
    return `PRC-${String(this.db.counters.pricing || 1).padStart(4, '0')}`;
  }

  public getNextSupplierId(): string {
    return `SUP-${String(this.db.counters.supplier || 1).padStart(4, '0')}`;
  }

  public getNextSupplierBillId(): string {
    return `SB-${String(this.db.counters.supplier_bill || 1).padStart(4, '0')}`;
  }

  public getPendingCostOrders(): Order[] {
    return this.db.orders.filter((o) => Boolean(o.needsCost));
  }

  public getFinancialSummary(): {
    totalSales: number;
    totalCost: number;
    ordersProfit: number;
    totalExpenses: number;
    netProfit: number;
    totalPaid: number;
    cashbox: number;
    totalRemaining: number;
  } {
    let totalSales = 0;
    let totalCost = 0;
    let ordersProfit = 0;
    let totalPaid = 0;
    let totalRemaining = 0;

    for (const o of this.db.orders) {
      totalSales += o.total_sale;
      totalCost += o.cost;
      ordersProfit += o.profit;
      totalPaid += o.paid;
      totalRemaining += o.remaining;
    }

    let totalExpenses = 0;
    for (const e of this.db.expenses || []) {
      totalExpenses += e.amount;
    }

    const netProfit = Number((ordersProfit - totalExpenses).toFixed(2));
    const cashbox = Number((totalPaid - totalExpenses).toFixed(2));

    return {
      totalSales: Number(totalSales.toFixed(2)),
      totalCost: Number(totalCost.toFixed(2)),
      ordersProfit: Number(ordersProfit.toFixed(2)),
      totalExpenses: Number(totalExpenses.toFixed(2)),
      netProfit,
      totalPaid: Number(totalPaid.toFixed(2)),
      cashbox,
      totalRemaining: Number(totalRemaining.toFixed(2)),
    };
  }

  public findDuplicateClient(name: string): Client | null {
    const norm = normalizeArabicName(name);
    if (!norm) return null;
    return this.db.clients.find((c) => c.normalized_name === norm) ?? null;
  }

  public getClientsWithStats(): ClientWithStats[] {
    return this.db.clients.map((c) => {
      const orders = this.db.orders.filter((o) => o.client_id === c.id);
      let total_sales = 0;
      let total_cost = 0;
      let total_profit = 0;
      let total_paid = 0;
      let total_remaining = 0;
      let last_order_date: string | null = null;
      for (const o of orders) {
        total_sales += o.total_sale;
        total_cost += o.cost;
        total_profit += o.profit;
        total_paid += o.paid;
        total_remaining += o.remaining;
        if (!last_order_date || o.order_date > last_order_date) {
          last_order_date = o.order_date;
        }
      }
      return {
        ...c,
        orders_count: orders.length,
        total_sales: Number(total_sales.toFixed(2)),
        total_cost: Number(total_cost.toFixed(2)),
        total_profit: Number(total_profit.toFixed(2)),
        total_paid: Number(total_paid.toFixed(2)),
        total_remaining: Number(total_remaining.toFixed(2)),
        last_order_date,
      };
    });
  }

  public getClientWithStatsById(id: string): ClientWithStats | null {
    return this.getClientsWithStats().find((c) => c.id === id) ?? null;
  }

  public createClient(input: {
    name: string;
    phone: string;
    tier: ClientTier;
    followup_priority?: FollowupPriority;
    notes: string;
    created_by: string;
    created_by_id?: string;
    fromEmployee?: boolean;
  }): { ok: boolean; client?: Client; queued?: boolean; duplicate?: Client; error?: string } {
    const trimmed = input.name.trim();
    if (!trimmed) return { ok: false, error: 'يرجى إدخال اسم العميل' };

    const dup = this.findDuplicateClient(trimmed);
    if (dup) return { ok: false, duplicate: dup, error: 'العميل مسجل مسبقاً في قاعدة البيانات' };

    if (input.fromEmployee && !this.employeeOnline) {
      const qItem: OfflineQueueItem = {
        queue_id: `Q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: 'create_client',
        created_at: nowISO(),
        employee_id: input.created_by_id || 'EMP-02',
        employee_name: input.created_by,
        payload: {
          name: trimmed,
          phone: input.phone.trim(),
          tier: input.tier || 'مفرق',
          followup_priority: input.followup_priority || 'عادية',
          notes: input.notes.trim(),
        },
      };
      this.db.offline_queue.push(qItem);
      this.persistAndNotify();
      return { ok: true, queued: true };
    }

    const id = this.getNextClientId();
    this.db.counters.client += 1;

    const client: Client = {
      id,
      name: trimmed,
      normalized_name: normalizeArabicName(trimmed),
      phone: input.phone.trim(),
      tier: input.tier || 'مفرق',
      followup_priority: input.followup_priority || 'عادية',
      notes: input.notes.trim(),
      created_by: input.created_by,
      created_at: nowISO(),
    };

    this.db.clients.unshift(client);
    this.persistAndNotify();
    return { ok: true, client };
  }

  public createOrder(input: {
    client_id: string;
    order_date?: string;
    cost: number;
    total_sale: number;
    paid: number | null; // null => defaults to total_sale
    photo_path: string;
    notes: string;
    created_by: string;
    created_by_id: string;
    fromEmployee?: boolean;
    needsCost?: boolean;
  }): { ok: boolean; order?: Order; invoice?: Invoice; queued?: boolean; error?: string } {
    const client = this.db.clients.find((c) => c.id === input.client_id);
    if (!client) return { ok: false, error: 'يرجى اختيار عميل مسجل' };
    if (!Number.isFinite(input.total_sale) || input.total_sale <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة المبيع كامل بشكل صحيح' };
    }

    const needsCost = Boolean(input.fromEmployee || input.needsCost);
    const cost = needsCost
      ? 0
      : Number.isFinite(input.cost) && input.cost >= 0
      ? Number(input.cost.toFixed(2))
      : 0;
    const total_sale = Number(input.total_sale.toFixed(2));
    const paid =
      input.paid === null || !Number.isFinite(input.paid)
        ? total_sale
        : Math.max(0, Math.min(total_sale, Number(input.paid.toFixed(2))));

    if (input.fromEmployee && !this.employeeOnline) {
      const qItem: OfflineQueueItem = {
        queue_id: `Q-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        type: 'create_order',
        created_at: nowISO(),
        employee_id: input.created_by_id,
        employee_name: input.created_by,
        payload: {
          client_id: client.id,
          client_name: client.name,
          order_date: input.order_date || todayISO(),
          cost: 0,
          needsCost: true,
          total_sale,
          paid,
          photo_path: input.photo_path || '',
          notes: input.notes.trim(),
        },
      };
      this.db.offline_queue.push(qItem);
      this.persistAndNotify();
      return { ok: true, queued: true };
    }

    const orderId = this.getNextOrderId();
    this.db.counters.order += 1;
    const invoiceId = this.getNextInvoiceId();
    this.db.counters.invoice += 1;

    const remaining = Math.max(0, Number((total_sale - paid).toFixed(2)));
    const profit = Number((total_sale - cost).toFixed(2));
    const orderDate = input.order_date || todayISO();
    const createdAt = nowISO();

    const order: Order = {
      id: orderId,
      client_id: client.id,
      client_name: client.name,
      order_date: orderDate,
      cost,
      needsCost,
      total_sale,
      paid,
      remaining,
      profit,
      invoice_id: invoiceId,
      photo_path: input.photo_path || '',
      notes: input.notes.trim(),
      created_by: input.created_by,
      created_by_id: input.created_by_id,
      created_at: createdAt,
    };

    const invoice: Invoice = {
      id: invoiceId,
      invoice_date: orderDate,
      order_id: orderId,
      client_id: client.id,
      client_name: client.name,
      total_amount: total_sale,
      paid_amount: paid,
      remaining_amount: remaining,
      status: computeInvoiceStatus(total_sale, paid),
      notes: input.notes.trim(),
    };

    this.db.orders.unshift(order);
    this.db.invoices.unshift(invoice);

    if (paid > 0) {
      const paymentId = this.db.counters.payment++;
      this.db.payments.unshift({
        id: paymentId,
        order_id: orderId,
        invoice_id: invoiceId,
        amount: paid,
        paid_at: createdAt,
        received_by: input.created_by,
        notes: remaining === 0 ? 'سداد كامل عند إنشاء الطلب' : 'دفعة مقدمة عند إنشاء الطلب',
      });
    }

    this.persistAndNotify();
    return { ok: true, order, invoice };
  }

  public recordPayment(input: {
    order_id: string;
    amount: number;
    received_by: string;
    notes?: string;
  }): { ok: boolean; error?: string; order?: Order } {
    const order = this.db.orders.find((o) => o.id === input.order_id);
    if (!order) return { ok: false, error: 'الطلب غير موجود' };
    if (order.remaining <= 0) return { ok: false, error: 'هذا الطلب مسدد بالكامل بالفعل' };
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      return { ok: false, error: 'أدخل مبلغ دفعة صحيحاً أكبر من صفر' };
    }

    const payAmount = Math.min(order.remaining, Number(input.amount.toFixed(2)));
    order.paid = Number((order.paid + payAmount).toFixed(2));
    order.remaining = Math.max(0, Number((order.total_sale - order.paid).toFixed(2)));

    const invoice = this.db.invoices.find((inv) => inv.order_id === order.id);
    if (invoice) {
      invoice.paid_amount = order.paid;
      invoice.remaining_amount = order.remaining;
      invoice.status = computeInvoiceStatus(invoice.total_amount, invoice.paid_amount);
    }

    const paymentId = this.db.counters.payment++;
    this.db.payments.unshift({
      id: paymentId,
      order_id: order.id,
      invoice_id: order.invoice_id,
      amount: payAmount,
      paid_at: nowISO(),
      received_by: input.received_by,
      notes: input.notes?.trim() || (order.remaining === 0 ? 'سداد كامل المتبقي' : 'دفعة سداد جزئية'),
    });

    this.persistAndNotify();
    return { ok: true, order };
  }

  public updateOrder(input: {
    id: string;
    client_id: string;
    order_date: string;
    cost: number;
    total_sale: number;
    paid: number;
    photo_path: string;
    notes: string;
  }): { ok: boolean; order?: Order; invoice?: Invoice; error?: string } {
    const order = this.db.orders.find((o) => o.id === input.id);
    if (!order) return { ok: false, error: 'الطلب غير موجود' };

    const client = this.db.clients.find((c) => c.id === input.client_id);
    if (!client) return { ok: false, error: 'يرجى اختيار عميل مسجل' };

    if (!Number.isFinite(input.total_sale) || input.total_sale <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة المبيع كامل أكبر من صفر' };
    }
    if (!Number.isFinite(input.cost) || input.cost < 0) {
      return { ok: false, error: 'يرجى إدخال قيمة التكلفة بشكل صحيح' };
    }
    if (!Number.isFinite(input.paid) || input.paid < 0) {
      return { ok: false, error: 'يرجى إدخال قيمة المدفوع بشكل صحيح' };
    }

    const cost = Number(input.cost.toFixed(2));
    const total_sale = Number(input.total_sale.toFixed(2));
    const paid = Math.max(0, Math.min(total_sale, Number(input.paid.toFixed(2))));
    const remaining = Math.max(0, Number((total_sale - paid).toFixed(2)));
    const profit = Number((total_sale - cost).toFixed(2));
    const orderDate = input.order_date.trim() || order.order_date || todayISO();
    const notes = input.notes.trim();

    order.client_id = client.id;
    order.client_name = client.name;
    order.order_date = orderDate;
    order.cost = cost;
    order.needsCost = false;
    order.total_sale = total_sale;
    order.paid = paid;
    order.remaining = remaining;
    order.profit = profit;
    order.photo_path = input.photo_path || '';
    order.notes = notes;

    const invoice = this.db.invoices.find(
      (inv) => inv.order_id === order.id || inv.id === order.invoice_id
    );
    if (invoice) {
      invoice.invoice_date = orderDate;
      invoice.client_id = client.id;
      invoice.client_name = client.name;
      invoice.total_amount = total_sale;
      invoice.paid_amount = paid;
      invoice.remaining_amount = remaining;
      invoice.status = computeInvoiceStatus(total_sale, paid);
      invoice.notes = notes;
    }

    this.persistAndNotify();
    return { ok: true, order, invoice };
  }

  public deleteOrder(orderId: string): { ok: boolean; error?: string } {
    const order = this.db.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'الطلب غير موجود' };

    this.db.orders = this.db.orders.filter((o) => o.id !== orderId);
    this.db.invoices = this.db.invoices.filter(
      (inv) => inv.order_id !== orderId && inv.id !== order.invoice_id
    );
    this.db.payments = this.db.payments.filter(
      (p) => p.order_id !== orderId && p.invoice_id !== order.invoice_id
    );

    this.persistAndNotify();
    return { ok: true };
  }

  public deleteClient(clientId: string): { ok: boolean; deletedOrdersCount: number; error?: string } {
    const client = this.db.clients.find((c) => c.id === clientId);
    if (!client) return { ok: false, deletedOrdersCount: 0, error: 'العميل غير موجود' };

    const clientOrders = this.db.orders.filter((o) => o.client_id === clientId);
    const orderIds = new Set(clientOrders.map((o) => o.id));
    const invoiceIds = new Set<string>();
    for (const o of clientOrders) {
      if (o.invoice_id) invoiceIds.add(o.invoice_id);
    }
    for (const inv of this.db.invoices) {
      if (inv.client_id === clientId || orderIds.has(inv.order_id)) {
        invoiceIds.add(inv.id);
      }
    }

    this.db.clients = this.db.clients.filter((c) => c.id !== clientId);
    this.db.orders = this.db.orders.filter((o) => o.client_id !== clientId);
    this.db.invoices = this.db.invoices.filter(
      (inv) => inv.client_id !== clientId && !orderIds.has(inv.order_id)
    );
    this.db.payments = this.db.payments.filter(
      (p) => !orderIds.has(p.order_id) && !invoiceIds.has(p.invoice_id)
    );
    this.db.offline_queue = this.db.offline_queue.filter(
      (q) => !(q.type === 'create_order' && q.payload.client_id === clientId)
    );
    if (Array.isArray(this.db.suppliers)) {
      for (const sup of this.db.suppliers) {
        if (sup.linked_client_id === clientId) {
          sup.linked_client_id = null;
        }
      }
    }

    this.persistAndNotify();
    return { ok: true, deletedOrdersCount: clientOrders.length };
  }

  public setEmployeeOnline(online: boolean): { syncedCount: number } {
    this.employeeOnline = online;
    let syncedCount = 0;
    if (online && this.db.offline_queue.length > 0) {
      syncedCount = this.flushOfflineQueue();
    } else {
      this.notify(false);
    }
    return { syncedCount };
  }

  public flushOfflineQueue(): number {
    if (!this.employeeOnline || this.db.offline_queue.length === 0) return 0;
    const items = [...this.db.offline_queue];
    this.db.offline_queue = [];
    let synced = 0;

    for (const item of items) {
      if (item.type === 'create_client') {
        const p = item.payload;
        const res = this.createClient({
          name: String(p.name || ''),
          phone: String(p.phone || ''),
          tier: (p.tier as ClientTier) || 'مفرق',
          followup_priority: (p.followup_priority as FollowupPriority) || 'عادية',
          notes: String(p.notes || ''),
          created_by: item.employee_name,
          created_by_id: item.employee_id,
          fromEmployee: false,
        });
        if (res.ok) synced += 1;
      } else if (item.type === 'create_order') {
        const p = item.payload;
        const res = this.createOrder({
          client_id: String(p.client_id || ''),
          order_date: String(p.order_date || todayISO()),
          cost: Number(p.cost || 0),
          total_sale: Number(p.total_sale || 0),
          paid: Number(p.paid ?? 0),
          photo_path: String(p.photo_path || ''),
          notes: String(p.notes || ''),
          created_by: item.employee_name,
          created_by_id: item.employee_id,
          fromEmployee: false,
          needsCost: p.needsCost !== false,
        });
        if (res.ok) synced += 1;
      }
    }

    this.persistAndNotify();
    return synced;
  }

  // Expenses CRUD
  public createExpense(input: {
    amount: number;
    note: string;
    created_by?: string;
  }): { ok: boolean; expense?: Expense; error?: string } {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة مصروف صحيحة أكبر من صفر' };
    }
    const note = input.note.trim();
    if (!note) {
      return { ok: false, error: 'يرجى إدخال ملاحظة توضح بند المصروف' };
    }
    if (!Array.isArray(this.db.expenses)) {
      this.db.expenses = [];
    }
    if (!this.db.counters.expense) {
      this.db.counters.expense = 1;
    }

    const id = this.getNextExpenseId();
    this.db.counters.expense += 1;

    const expense: Expense = {
      id,
      amount: Number(input.amount.toFixed(2)),
      note,
      created_at: nowISO(),
      created_by: input.created_by || 'المدير',
    };

    this.db.expenses.unshift(expense);
    this.persistAndNotify();
    return { ok: true, expense };
  }

  public deleteExpense(expenseId: string): { ok: boolean; error?: string } {
    const exists = (this.db.expenses || []).some((e) => e.id === expenseId);
    if (!exists) return { ok: false, error: 'المصروف غير موجود' };
    this.db.expenses = (this.db.expenses || []).filter((e) => e.id !== expenseId);
    this.persistAndNotify();
    return { ok: true };
  }

  // Materials CRUD
  public upsertMaterial(input: Omit<MaterialPrice, 'id' | 'updated_at'> & { id?: string }): MaterialPrice {
    const today = todayISO();
    if (input.id) {
      const existing = this.db.materials_prices.find((m) => m.id === input.id);
      if (existing) {
        Object.assign(existing, {
          material_name: input.material_name.trim(),
          thickness: input.thickness.trim(),
          sheet_dimensions: input.sheet_dimensions.trim(),
          sheet_cost: Number(input.sheet_cost) || 0,
          retail_price: Number(input.retail_price) || 0,
          wholesale_price: Number(input.wholesale_price) || 0,
          cutting_rate: Number(input.cutting_rate) || 0,
          unit: input.unit.trim() || 'لوح',
          notes: input.notes.trim(),
          updated_at: today,
        });
        this.persistAndNotify();
        return existing;
      }
    }

    const id = this.getNextMaterialId();
    this.db.counters.material += 1;
    const mat: MaterialPrice = {
      id,
      material_name: input.material_name.trim(),
      thickness: input.thickness.trim(),
      sheet_dimensions: input.sheet_dimensions.trim(),
      sheet_cost: Number(input.sheet_cost) || 0,
      retail_price: Number(input.retail_price) || 0,
      wholesale_price: Number(input.wholesale_price) || 0,
      cutting_rate: Number(input.cutting_rate) || 0,
      unit: input.unit.trim() || 'لوح',
      notes: input.notes.trim(),
      updated_at: today,
    };
    this.db.materials_prices.unshift(mat);
    this.persistAndNotify();
    return mat;
  }

  public deleteMaterial(id: string): void {
    this.db.materials_prices = this.db.materials_prices.filter((m) => m.id !== id);
    this.persistAndNotify();
  }

  // Pricing (التسعير) CRUD & Settings
  public updatePricingSettings(input: {
    usdExchangeRate?: number;
    hourlyRateUsd?: number;
    hourlyRateNote?: string;
  }): { ok: boolean; error?: string } {
    if (input.usdExchangeRate !== undefined) {
      if (!Number.isFinite(input.usdExchangeRate) || input.usdExchangeRate <= 0) {
        return { ok: false, error: 'يرجى إدخال سعر صرف دولار صحيح أكبر من صفر' };
      }
      this.db.usdExchangeRate = Number(input.usdExchangeRate.toFixed(2));
    }
    if (input.hourlyRateUsd !== undefined) {
      if (!Number.isFinite(input.hourlyRateUsd) || input.hourlyRateUsd < 0) {
        return { ok: false, error: 'يرجى إدخال تسعيرة الساعة الواحدة بشكل صحيح' };
      }
      this.db.hourlyRateUsd = Number(input.hourlyRateUsd.toFixed(4));
    }
    if (input.hourlyRateNote !== undefined) {
      this.db.hourlyRateNote = input.hourlyRateNote.trim();
    }
    this.persistAndNotify();
    return { ok: true };
  }

  public upsertPricingItem(input: {
    id?: string;
    name: string;
    retailUsd: number;
    wholesaleUsd: number;
    isOutOfStock: boolean;
    notes: string;
  }): { ok: boolean; item?: PricingItem; error?: string } {
    const name = input.name.trim();
    if (!name) {
      return { ok: false, error: 'يرجى إدخال اسم المادة' };
    }
    if (!Number.isFinite(input.retailUsd) || input.retailUsd < 0) {
      return { ok: false, error: 'يرجى إدخال سعر المفرق بالدولار بشكل صحيح' };
    }
    if (!Number.isFinite(input.wholesaleUsd) || input.wholesaleUsd < 0) {
      return { ok: false, error: 'يرجى إدخال سعر الجملة بالدولار بشكل صحيح' };
    }
    if (!Array.isArray(this.db.pricingItems)) {
      this.db.pricingItems = [];
    }
    if (!this.db.counters.pricing) {
      this.db.counters.pricing = 1;
    }

    const today = todayISO();
    const retailUsd = Number(input.retailUsd.toFixed(4));
    const wholesaleUsd = Number(input.wholesaleUsd.toFixed(4));

    if (input.id) {
      const existing = this.db.pricingItems.find((p) => p.id === input.id);
      if (existing) {
        existing.name = name;
        existing.retailUsd = retailUsd;
        existing.wholesaleUsd = wholesaleUsd;
        existing.isOutOfStock = Boolean(input.isOutOfStock);
        existing.notes = input.notes.trim();
        existing.updated_at = today;
        this.persistAndNotify();
        return { ok: true, item: existing };
      }
    }

    const id = this.getNextPricingId();
    this.db.counters.pricing += 1;
    const item: PricingItem = {
      id,
      name,
      retailUsd,
      wholesaleUsd,
      isOutOfStock: Boolean(input.isOutOfStock),
      notes: input.notes.trim(),
      updated_at: today,
    };
    this.db.pricingItems.unshift(item);
    this.persistAndNotify();
    return { ok: true, item };
  }

  public togglePricingItemStock(id: string): { ok: boolean; item?: PricingItem; error?: string } {
    const item = (this.db.pricingItems || []).find((p) => p.id === id);
    if (!item) return { ok: false, error: 'المادة غير موجودة' };
    item.isOutOfStock = !item.isOutOfStock;
    item.updated_at = todayISO();
    this.persistAndNotify();
    return { ok: true, item };
  }

  public deletePricingItem(id: string): { ok: boolean; error?: string } {
    const exists = (this.db.pricingItems || []).some((p) => p.id === id);
    if (!exists) return { ok: false, error: 'المادة غير موجودة' };
    this.db.pricingItems = (this.db.pricingItems || []).filter((p) => p.id !== id);
    this.persistAndNotify();
    return { ok: true };
  }

  // Employees CRUD (Create, Edit, Toggle Active, Delete) with immediate backend REST sync
  public addEmployee(input: { name: string; pin_code: string; role: EmployeeRole }): Employee {
    const id = this.getNextEmployeeId();
    this.db.counters.employee += 1;
    const emp: Employee = {
      id,
      name: input.name.trim(),
      pin_code: normalizeDigits(input.pin_code).trim(),
      role: input.role,
      is_active: true,
      created_at: nowISO(),
    };
    this.db.employees.push(emp);

    const serverUrl = this.getActiveAdminServerUrl();
    if (serverUrl) {
      this.persistAndNotify(true, true, true);
      void createEmployeeRemote(serverUrl, {
        id: emp.id,
        name: emp.name,
        pin_code: emp.pin_code,
        role: emp.role,
        is_active: emp.is_active,
      }).then((res) => {
        if (res.ok) {
          if (Array.isArray(res.connectedEmployees)) {
            this.connectedEmployees = res.connectedEmployees;
          }
          if (res.snapshot) {
            this.applyIncomingSnapshot(res.snapshot, false);
          }
        } else {
          this.scheduleAdminServerPush();
        }
      });
    } else {
      this.persistAndNotify();
    }
    return emp;
  }

  public updateEmployee(input: {
    id: string;
    name: string;
    pin_code: string;
    role: EmployeeRole;
    is_active: boolean;
  }): { ok: boolean; employee?: Employee; error?: string } {
    const emp = this.db.employees.find((e) => e.id === input.id);
    if (!emp) return { ok: false, error: 'حساب الموظف غير موجود' };

    const name = input.name.trim();
    const pinCode = normalizeDigits(input.pin_code).trim();
    if (!name) return { ok: false, error: 'يرجى إدخال اسم الموظف' };
    if (!pinCode) return { ok: false, error: 'يرجى إدخال رمز الدخول PIN' };

    emp.name = name;
    emp.pin_code = pinCode;
    if (emp.id === 'EMP-01') {
      emp.role = 'admin';
      emp.is_active = true;
    } else {
      emp.role = input.role === 'admin' ? 'admin' : 'employee';
      emp.is_active = Boolean(input.is_active);
    }

    const serverUrl = this.getActiveAdminServerUrl();
    if (serverUrl) {
      this.persistAndNotify(true, true, true);
      void updateEmployeeRemote(serverUrl, emp.id, {
        name: emp.name,
        pin_code: emp.pin_code,
        role: emp.role,
        is_active: emp.is_active,
      }).then((res) => {
        if (res.ok) {
          if (Array.isArray(res.connectedEmployees)) {
            this.connectedEmployees = res.connectedEmployees;
          }
          if (res.snapshot) {
            this.applyIncomingSnapshot(res.snapshot, false);
          }
        } else {
          this.scheduleAdminServerPush();
        }
      });
    } else {
      this.persistAndNotify();
    }

    return { ok: true, employee: emp };
  }

  public toggleEmployeeActive(id: string): { ok: boolean; employee?: Employee; error?: string } {
    const emp = this.db.employees.find((e) => e.id === id);
    if (!emp) return { ok: false, error: 'حساب الموظف غير موجود' };
    if (emp.id === 'EMP-01') return { ok: false, error: 'لا يمكن إيقاف حساب المدير الرئيسي' };

    emp.is_active = !emp.is_active;

    const serverUrl = this.getActiveAdminServerUrl();
    if (serverUrl) {
      this.persistAndNotify(true, true, true);
      void updateEmployeeRemote(serverUrl, emp.id, {
        is_active: emp.is_active,
      }).then((res) => {
        if (res.ok) {
          if (Array.isArray(res.connectedEmployees)) {
            this.connectedEmployees = res.connectedEmployees;
          }
          if (res.snapshot) {
            this.applyIncomingSnapshot(res.snapshot, false);
          }
        } else {
          this.scheduleAdminServerPush();
        }
      });
    } else {
      this.persistAndNotify();
    }

    return { ok: true, employee: emp };
  }

  public deleteEmployee(id: string): { ok: boolean; error?: string } {
    if (id === 'EMP-01') {
      return { ok: false, error: 'لا يمكن حذف حساب المدير الرئيسي' };
    }
    const exists = this.db.employees.some((e) => e.id === id);
    if (!exists) {
      return { ok: false, error: 'حساب الموظف غير موجود' };
    }

    this.db.employees = this.db.employees.filter((e) => e.id !== id);

    const serverUrl = this.getActiveAdminServerUrl();
    if (serverUrl) {
      this.persistAndNotify(true, true, true);
      void deleteEmployeeRemote(serverUrl, id).then((res) => {
        if (res.ok) {
          if (Array.isArray(res.connectedEmployees)) {
            this.connectedEmployees = res.connectedEmployees;
          }
          if (res.snapshot) {
            this.applyIncomingSnapshot(res.snapshot, false);
          }
        } else {
          this.scheduleAdminServerPush();
        }
      });
    } else {
      this.persistAndNotify();
    }

    return { ok: true };
  }

  public updateServerUrl(url: string, shouldNotify = true): { ok: boolean; error?: string } {
    const v = validateServerUrl(url);
    if (!v.ok || !v.url) {
      return { ok: false, error: v.error || 'رابط الخادم غير صالح' };
    }
    this.db.server_url = v.url;
    this.persistAndNotify(true, shouldNotify);
    return { ok: true };
  }

  // Suppliers & Supplier Bills CRUD
  public getSuppliersWithStats(): SupplierWithStats[] {
    const suppliers = Array.isArray(this.db.suppliers) ? this.db.suppliers : [];
    const bills = Array.isArray(this.db.supplier_bills) ? this.db.supplier_bills : [];

    return suppliers.map((sup) => {
      const supBills = bills.filter((b) => b.supplier_id === sup.id);
      let total_amount = 0;
      let total_paid = 0;
      let total_remaining = 0;
      let due_bills_count = 0;
      let last_bill_date: string | null = null;

      for (const b of supBills) {
        total_amount += b.total_amount;
        total_paid += b.paid_amount;
        total_remaining += b.remaining_amount;
        if (b.remaining_amount > 0) due_bills_count += 1;
        if (!last_bill_date || b.bill_date > last_bill_date) {
          last_bill_date = b.bill_date;
        }
      }

      return {
        ...sup,
        bills_count: supBills.length,
        due_bills_count,
        total_amount: Number(total_amount.toFixed(2)),
        total_paid: Number(total_paid.toFixed(2)),
        total_remaining: Number(total_remaining.toFixed(2)),
        last_bill_date,
      };
    });
  }

  public getDueSupplierBills(): SupplierBill[] {
    const bills = Array.isArray(this.db.supplier_bills) ? this.db.supplier_bills : [];
    return bills.filter((b) => b.remaining_amount > 0);
  }

  public getSuppliersWithDuePayments(): SupplierWithStats[] {
    return this.getSuppliersWithStats().filter((s) => s.total_remaining > 0);
  }

  public getSupplierSummary(): {
    suppliersCount: number;
    dueSuppliersCount: number;
    billsCount: number;
    dueBillsCount: number;
    totalAmount: number;
    totalPaid: number;
    totalRemaining: number;
  } {
    const suppliers = this.getSuppliersWithStats();
    const bills = Array.isArray(this.db.supplier_bills) ? this.db.supplier_bills : [];
    let totalAmount = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let dueBillsCount = 0;
    for (const b of bills) {
      totalAmount += b.total_amount;
      totalPaid += b.paid_amount;
      totalRemaining += b.remaining_amount;
      if (b.remaining_amount > 0) dueBillsCount += 1;
    }
    return {
      suppliersCount: suppliers.length,
      dueSuppliersCount: suppliers.filter((s) => s.total_remaining > 0).length,
      billsCount: bills.length,
      dueBillsCount,
      totalAmount: Number(totalAmount.toFixed(2)),
      totalPaid: Number(totalPaid.toFixed(2)),
      totalRemaining: Number(totalRemaining.toFixed(2)),
    };
  }

  public createSupplier(input: {
    name: string;
    phone?: string;
    linked_client_id?: string | null;
    notes?: string;
  }): { ok: boolean; supplier?: Supplier; error?: string } {
    if (!Array.isArray(this.db.suppliers)) {
      this.db.suppliers = [];
    }
    if (!this.db.counters.supplier) {
      this.db.counters.supplier = 1;
    }

    const linkedClient = input.linked_client_id
      ? this.db.clients.find((c) => c.id === input.linked_client_id) || null
      : null;

    const name = (input.name || linkedClient?.name || '').trim();
    if (!name) {
      return { ok: false, error: 'يرجى إدخال اسم المورد أو اختيار عميل لربطه' };
    }

    const phone = (input.phone ?? linkedClient?.phone ?? '').trim();
    const notes = (input.notes ?? '').trim();

    const id = this.getNextSupplierId();
    this.db.counters.supplier += 1;

    const supplier: Supplier = {
      id,
      name,
      phone,
      linked_client_id: linkedClient ? linkedClient.id : null,
      notes,
      created_at: nowISO(),
    };

    this.db.suppliers.unshift(supplier);
    this.persistAndNotify();
    return { ok: true, supplier };
  }

  public updateSupplier(input: {
    id: string;
    name: string;
    phone?: string;
    linked_client_id?: string | null;
    notes?: string;
  }): { ok: boolean; supplier?: Supplier; error?: string } {
    const supplier = (this.db.suppliers || []).find((s) => s.id === input.id);
    if (!supplier) return { ok: false, error: 'المورد غير موجود' };

    const name = input.name.trim();
    if (!name) return { ok: false, error: 'يرجى إدخال اسم المورد' };

    const linkedClient = input.linked_client_id
      ? this.db.clients.find((c) => c.id === input.linked_client_id) || null
      : null;

    supplier.name = name;
    supplier.phone = (input.phone ?? '').trim();
    supplier.linked_client_id = linkedClient ? linkedClient.id : null;
    supplier.notes = (input.notes ?? '').trim();

    for (const bill of this.db.supplier_bills || []) {
      if (bill.supplier_id === supplier.id) {
        bill.supplier_name = supplier.name;
      }
    }

    this.persistAndNotify();
    return { ok: true, supplier };
  }

  public deleteSupplier(supplierId: string): { ok: boolean; deletedBillsCount: number; error?: string } {
    const exists = (this.db.suppliers || []).some((s) => s.id === supplierId);
    if (!exists) return { ok: false, deletedBillsCount: 0, error: 'المورد غير موجود' };

    const deletedBillsCount = (this.db.supplier_bills || []).filter((b) => b.supplier_id === supplierId).length;
    this.db.suppliers = (this.db.suppliers || []).filter((s) => s.id !== supplierId);
    this.db.supplier_bills = (this.db.supplier_bills || []).filter((b) => b.supplier_id !== supplierId);

    this.persistAndNotify();
    return { ok: true, deletedBillsCount };
  }

  public createSupplierBill(input: {
    supplier_id?: string;
    new_supplier_name?: string;
    new_supplier_phone?: string;
    linked_client_id?: string | null;
    bill_date?: string;
    total_amount: number;
    paid_amount?: number;
    notes?: string;
    created_by?: string;
  }): { ok: boolean; bill?: SupplierBill; supplier?: Supplier; error?: string } {
    if (!Array.isArray(this.db.suppliers)) {
      this.db.suppliers = [];
    }
    if (!Array.isArray(this.db.supplier_bills)) {
      this.db.supplier_bills = [];
    }
    if (!this.db.counters.supplier) {
      this.db.counters.supplier = 1;
    }
    if (!this.db.counters.supplier_bill) {
      this.db.counters.supplier_bill = 1;
    }

    if (!Number.isFinite(input.total_amount) || input.total_amount <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة الفاتورة الإجمالية أكبر من صفر' };
    }

    const total_amount = Number(input.total_amount.toFixed(2));
    const rawPaid = input.paid_amount;
    if (rawPaid !== undefined && (!Number.isFinite(rawPaid) || rawPaid < 0)) {
      return { ok: false, error: 'يرجى إدخال المبلغ المدفوع بشكل صحيح' };
    }
    const paid_amount =
      rawPaid === undefined || !Number.isFinite(rawPaid)
        ? 0
        : Math.max(0, Math.min(total_amount, Number(rawPaid.toFixed(2))));
    const remaining_amount = Math.max(0, Number((total_amount - paid_amount).toFixed(2)));

    let supplier: Supplier | undefined;
    if (input.supplier_id) {
      supplier = this.db.suppliers.find((s) => s.id === input.supplier_id);
      if (!supplier) return { ok: false, error: 'المورد المختار غير موجود' };
    } else {
      const linkedClient = input.linked_client_id
        ? this.db.clients.find((c) => c.id === input.linked_client_id) || null
        : null;
      const trimmedName = (input.new_supplier_name || linkedClient?.name || '').trim();
      if (!trimmedName) {
        return { ok: false, error: 'يرجى اختيار مورد أو إدخال اسم مورد جديد' };
      }

      // Reuse matching supplier if linked to same client or exact normalized name
      const norm = normalizeArabicName(trimmedName);
      supplier = this.db.suppliers.find(
        (s) =>
          (linkedClient && s.linked_client_id === linkedClient.id) ||
          normalizeArabicName(s.name) === norm
      );

      if (!supplier) {
        const supId = this.getNextSupplierId();
        this.db.counters.supplier += 1;
        supplier = {
          id: supId,
          name: trimmedName,
          phone: (input.new_supplier_phone ?? linkedClient?.phone ?? '').trim(),
          linked_client_id: linkedClient ? linkedClient.id : null,
          notes: '',
          created_at: nowISO(),
        };
        this.db.suppliers.unshift(supplier);
      }
    }

    const billId = this.getNextSupplierBillId();
    this.db.counters.supplier_bill += 1;

    const bill: SupplierBill = {
      id: billId,
      supplier_id: supplier.id,
      supplier_name: supplier.name,
      bill_date: (input.bill_date || '').trim() || todayISO(),
      total_amount,
      paid_amount,
      remaining_amount,
      notes: (input.notes || '').trim(),
      created_by: input.created_by || 'المدير',
      created_at: nowISO(),
    };

    this.db.supplier_bills.unshift(bill);
    this.persistAndNotify();
    return { ok: true, bill, supplier };
  }

  public recordSupplierBillPayment(input: {
    bill_id: string;
    amount: number;
    paid_by?: string;
    notes?: string;
  }): { ok: boolean; bill?: SupplierBill; error?: string } {
    const bill = (this.db.supplier_bills || []).find((b) => b.id === input.bill_id);
    if (!bill) return { ok: false, error: 'فاتورة المورد غير موجودة' };
    if (bill.remaining_amount <= 0) return { ok: false, error: 'هذه الفاتورة مسددة بالكامل بالفعل' };
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      return { ok: false, error: 'أدخل مبلغ دفعة صحيحاً أكبر من صفر' };
    }

    const payAmount = Math.min(bill.remaining_amount, Number(input.amount.toFixed(2)));
    bill.paid_amount = Number((bill.paid_amount + payAmount).toFixed(2));
    bill.remaining_amount = Math.max(0, Number((bill.total_amount - bill.paid_amount).toFixed(2)));

    const extraNote = input.notes?.trim();
    if (extraNote) {
      bill.notes = bill.notes ? `${bill.notes} | دفعة: ${extraNote}` : `دفعة: ${extraNote}`;
    }

    this.persistAndNotify();
    return { ok: true, bill };
  }

  public updateSupplierBill(input: {
    id: string;
    supplier_id: string;
    bill_date: string;
    total_amount: number;
    paid_amount: number;
    notes: string;
  }): { ok: boolean; bill?: SupplierBill; error?: string } {
    const bill = (this.db.supplier_bills || []).find((b) => b.id === input.id);
    if (!bill) return { ok: false, error: 'فاتورة المورد غير موجودة' };

    const supplier = (this.db.suppliers || []).find((s) => s.id === input.supplier_id);
    if (!supplier) return { ok: false, error: 'المورد المختار غير موجود' };

    if (!Number.isFinite(input.total_amount) || input.total_amount <= 0) {
      return { ok: false, error: 'يرجى إدخال قيمة الفاتورة أكبر من صفر' };
    }
    if (!Number.isFinite(input.paid_amount) || input.paid_amount < 0) {
      return { ok: false, error: 'يرجى إدخال المبلغ المدفوع بشكل صحيح' };
    }

    const total_amount = Number(input.total_amount.toFixed(2));
    const paid_amount = Math.max(0, Math.min(total_amount, Number(input.paid_amount.toFixed(2))));
    const remaining_amount = Math.max(0, Number((total_amount - paid_amount).toFixed(2)));

    bill.supplier_id = supplier.id;
    bill.supplier_name = supplier.name;
    bill.bill_date = input.bill_date.trim() || bill.bill_date || todayISO();
    bill.total_amount = total_amount;
    bill.paid_amount = paid_amount;
    bill.remaining_amount = remaining_amount;
    bill.notes = input.notes.trim();

    this.persistAndNotify();
    return { ok: true, bill };
  }

  public deleteSupplierBill(billId: string): { ok: boolean; error?: string } {
    const exists = (this.db.supplier_bills || []).some((b) => b.id === billId);
    if (!exists) return { ok: false, error: 'فاتورة المورد غير موجودة' };
    this.db.supplier_bills = (this.db.supplier_bills || []).filter((b) => b.id !== billId);
    this.persistAndNotify();
    return { ok: true };
  }

  public importBackup(jsonText: string): { ok: boolean; error?: string } {
    try {
      const parsed = JSON.parse(jsonText) as DatabaseSnapshot;
      if (!parsed || !Array.isArray(parsed.clients) || !Array.isArray(parsed.orders)) {
        return { ok: false, error: 'ملف النسخة الاحتياطية غير صالح' };
      }
      const seed = createSeedDatabase();
      this.db = {
        ...parsed,
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        suppliers: Array.isArray(parsed.suppliers) ? parsed.suppliers : [],
        supplier_bills: Array.isArray(parsed.supplier_bills) ? parsed.supplier_bills : [],
        usdExchangeRate:
          typeof parsed.usdExchangeRate === 'number' && Number.isFinite(parsed.usdExchangeRate) && parsed.usdExchangeRate > 0
            ? parsed.usdExchangeRate
            : seed.usdExchangeRate,
        hourlyRateUsd:
          typeof parsed.hourlyRateUsd === 'number' && Number.isFinite(parsed.hourlyRateUsd) && parsed.hourlyRateUsd >= 0
            ? parsed.hourlyRateUsd
            : seed.hourlyRateUsd,
        hourlyRateNote:
          typeof parsed.hourlyRateNote === 'string' ? parsed.hourlyRateNote : seed.hourlyRateNote,
        pricingItems: Array.isArray(parsed.pricingItems) ? parsed.pricingItems : seed.pricingItems,
        counters: {
          ...seed.counters,
          ...(parsed.counters || {}),
        },
      };
      this.persistAndNotify();
      return { ok: true };
    } catch {
      return { ok: false, error: 'تعذر قراءة ملف JSON' };
    }
  }

  public resetToSeed(): void {
    this.db = createSeedDatabase();
    if (!isElectronApp() && !isStandaloneEmployeeMode()) {
      this.adminOnline = true;
    }
    this.persistAndNotify();
  }
}

export const store = new CRMStore();
