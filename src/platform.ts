import { AdminRemoteConfig, DatabaseSnapshot, EmployeeServerConfig } from './types';

const memoryFallback = new Map<string, string>();
const CHANNEL_NAME = 'laser_crm_desktop_sync_v1';
const ADMIN_REMOTE_CONFIG_KEY = 'crm_admin_remote_config_v1';
const EMPLOYEE_SERVER_CONFIG_KEY = 'crm_employee_server_config_v1';

const DB_KEYS = {
  core: 'crm_core_v1',
  clients: 'crm_clients_v1',
  orders: 'crm_orders_v1',
  invoices: 'crm_invoices_v1',
  payments: 'crm_payments_v1',
  expenses: 'crm_expenses_v1',
  suppliers: 'crm_suppliers_v1',
  supplier_bills: 'crm_supplier_bills_v1',
  legacy: 'laser_crm_desktop_db_v1',
} as const;

let channel: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  channel = null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function readKey<T = unknown>(key: string): Promise<T | null> {
  const pfStorage = window.pillowfort?.storage;

  if (pfStorage?.get) {
    try {
      const val = await withTimeout(pfStorage.get<T>(key, null as unknown as T), 800, null);
      if (val !== null && val !== undefined) return val;
    } catch {
      // fall through
    }
  } else if (pfStorage?.getItem) {
    try {
      const val = await withTimeout(Promise.resolve(pfStorage.getItem(key)), 800, null);
      if (typeof val === 'string') {
        try {
          return JSON.parse(val) as T;
        } catch {
          return val as unknown as T;
        }
      }
    } catch {
      // fall through
    }
  }

  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) {
      try {
        return JSON.parse(raw) as T;
      } catch {
        return raw as unknown as T;
      }
    }
  } catch {
    // sandboxed iframe SecurityError -> fallback to in-memory Map
  }

  const mem = memoryFallback.get(key);
  if (mem !== undefined) {
    try {
      return JSON.parse(mem) as T;
    } catch {
      return mem as unknown as T;
    }
  }

  return null;
}

function writeKey(key: string, value: unknown): void {
  let serialized = '';
  try {
    serialized = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    return;
  }

  memoryFallback.set(key, serialized);

  const pfStorage = window.pillowfort?.storage;
  if (pfStorage?.set) {
    try {
      void pfStorage.set(key, value).catch(() => {});
    } catch {
      // ignore
    }
  } else if (pfStorage?.setItem) {
    try {
      void Promise.resolve(pfStorage.setItem(key, serialized)).catch(() => {});
    } catch {
      // ignore
    }
  }

  try {
    window.localStorage.setItem(key, serialized);
  } catch {
    // ignore in sandboxed iframe
  }
}

export function splitSnapshotToEntries(db: DatabaseSnapshot): Record<string, unknown> {
  let ordersForStorage = db.orders;
  try {
    const rawOrders = JSON.stringify(db.orders);
    if (rawOrders.length > 56000) {
      // Preserve all order data; trim oldest inline base64 dataURLs first if needed to stay under 64 KB key quota
      const copy = db.orders.map((o) => ({ ...o }));
      for (let i = copy.length - 1; i >= 0; i--) {
        if (copy[i].photo_path.startsWith('data:')) {
          copy[i].photo_path = '';
          if (JSON.stringify(copy).length <= 56000) break;
        }
      }
      ordersForStorage = copy;
    }
  } catch {
    // keep as is
  }

  return {
    [DB_KEYS.core]: {
      version: db.version,
      server_url: db.server_url,
      counters: db.counters,
      usdExchangeRate: db.usdExchangeRate,
      hourlyRateUsd: db.hourlyRateUsd,
      hourlyRateNote: db.hourlyRateNote,
      pricingItems: Array.isArray(db.pricingItems) ? db.pricingItems : [],
      employees: db.employees,
      materials_prices: db.materials_prices,
      offline_queue: db.offline_queue,
    },
    [DB_KEYS.clients]: db.clients,
    [DB_KEYS.orders]: ordersForStorage,
    [DB_KEYS.invoices]: db.invoices,
    [DB_KEYS.payments]: db.payments,
    [DB_KEYS.expenses]: Array.isArray(db.expenses) ? db.expenses : [],
    [DB_KEYS.suppliers]: Array.isArray(db.suppliers) ? db.suppliers : [],
    [DB_KEYS.supplier_bills]: Array.isArray(db.supplier_bills) ? db.supplier_bills : [],
  };
}

export async function loadDatabaseSnapshot(): Promise<DatabaseSnapshot | null> {
  try {
    const [core, clients, orders, invoices, payments, expenses, suppliers, supplierBills] = await Promise.all([
      readKey<Partial<DatabaseSnapshot>>(DB_KEYS.core),
      readKey<DatabaseSnapshot['clients']>(DB_KEYS.clients),
      readKey<DatabaseSnapshot['orders']>(DB_KEYS.orders),
      readKey<DatabaseSnapshot['invoices']>(DB_KEYS.invoices),
      readKey<DatabaseSnapshot['payments']>(DB_KEYS.payments),
      readKey<DatabaseSnapshot['expenses']>(DB_KEYS.expenses),
      readKey<DatabaseSnapshot['suppliers']>(DB_KEYS.suppliers),
      readKey<DatabaseSnapshot['supplier_bills']>(DB_KEYS.supplier_bills),
    ]);

    if (core && typeof core === 'object' && Array.isArray(clients) && Array.isArray(orders)) {
      return {
        version: typeof core.version === 'number' ? core.version : 1,
        server_url: typeof core.server_url === 'string' ? core.server_url : 'http://192.168.1.100:3000',
        counters: core.counters as DatabaseSnapshot['counters'],
        usdExchangeRate:
          typeof core.usdExchangeRate === 'number' ? core.usdExchangeRate : (undefined as unknown as number),
        hourlyRateUsd:
          typeof core.hourlyRateUsd === 'number' ? core.hourlyRateUsd : (undefined as unknown as number),
        hourlyRateNote:
          typeof core.hourlyRateNote === 'string' ? core.hourlyRateNote : (undefined as unknown as string),
        pricingItems: Array.isArray(core.pricingItems)
          ? core.pricingItems
          : (undefined as unknown as DatabaseSnapshot['pricingItems']),
        employees: Array.isArray(core.employees) ? core.employees : [],
        materials_prices: Array.isArray(core.materials_prices) ? core.materials_prices : [],
        offline_queue: Array.isArray(core.offline_queue) ? core.offline_queue : [],
        clients,
        orders,
        invoices: Array.isArray(invoices) ? invoices : [],
        payments: Array.isArray(payments) ? payments : [],
        expenses: Array.isArray(expenses) ? expenses : [],
        suppliers: Array.isArray(suppliers) ? suppliers : [],
        supplier_bills: Array.isArray(supplierBills) ? supplierBills : [],
      };
    }
  } catch {
    // fall through to legacy key
  }

  // Backward-compatible legacy single-key check
  try {
    const legacy = await readKey<DatabaseSnapshot | string>(DB_KEYS.legacy);
    if (legacy) {
      const parsed = typeof legacy === 'string' ? (JSON.parse(legacy) as DatabaseSnapshot) : legacy;
      if (parsed && Array.isArray(parsed.clients) && Array.isArray(parsed.orders)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export function saveDatabaseSnapshot(db: DatabaseSnapshot): void {
  const entries = splitSnapshotToEntries(db);
  for (const [k, v] of Object.entries(entries)) {
    writeKey(k, v);
  }
}

export function registerAutoSave(getSnapshot: () => DatabaseSnapshot): () => void {
  const pfStorage = window.pillowfort?.storage;
  if (pfStorage?.onAutoSave) {
    try {
      return pfStorage.onAutoSave(() => splitSnapshotToEntries(getSnapshot()), { intervalMs: 10000 });
    } catch {
      return () => {};
    }
  }
  return () => {};
}

export function broadcastSync(payload: unknown): void {
  try {
    channel?.postMessage(payload);
  } catch {
    // ignore
  }
}

export function onBroadcastSync(handler: (payload: unknown) => void): void {
  if (!channel) return;
  channel.onmessage = (event) => {
    handler(event.data);
  };
}

export async function loadAdminRemoteConfig(): Promise<AdminRemoteConfig | null> {
  try {
    const raw = await readKey<Partial<AdminRemoteConfig>>(ADMIN_REMOTE_CONFIG_KEY);
    if (raw && typeof raw === 'object') {
      return {
        mode: raw.mode === 'remote' ? 'remote' : 'local',
        remoteUrl: typeof raw.remoteUrl === 'string' ? raw.remoteUrl.trim() : '',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveAdminRemoteConfig(config: AdminRemoteConfig): void {
  writeKey(ADMIN_REMOTE_CONFIG_KEY, {
    mode: config.mode === 'remote' ? 'remote' : 'local',
    remoteUrl: String(config.remoteUrl || '').trim(),
  });
}

export async function loadEmployeeServerConfig(): Promise<EmployeeServerConfig | null> {
  try {
    const raw = await readKey<Partial<EmployeeServerConfig>>(EMPLOYEE_SERVER_CONFIG_KEY);
    if (raw && typeof raw === 'object') {
      return {
        mode: raw.mode === 'local' ? 'local' : 'remote',
        remoteUrl: typeof raw.remoteUrl === 'string' ? raw.remoteUrl.trim() : '',
        localUrl: typeof raw.localUrl === 'string' ? raw.localUrl.trim() : 'http://127.0.0.1:3000',
      };
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveEmployeeServerConfig(config: EmployeeServerConfig): void {
  writeKey(EMPLOYEE_SERVER_CONFIG_KEY, {
    mode: config.mode === 'local' ? 'local' : 'remote',
    remoteUrl: String(config.remoteUrl || '').trim(),
    localUrl: String(config.localUrl || '').trim() || 'http://127.0.0.1:3000',
  });
}
