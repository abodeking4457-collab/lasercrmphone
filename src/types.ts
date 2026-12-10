export type EmployeeRole = 'admin' | 'employee';

export interface Employee {
  id: string; // EMP-01
  name: string;
  pin_code: string;
  role: EmployeeRole;
  is_active: boolean;
  created_at: string;
}

export type ClientTier = 'مفرق' | 'جملة' | 'VIP';
export type FollowupPriority = 'عادية' | 'عالية';

export interface Client {
  id: string; // c-0016
  name: string;
  normalized_name: string;
  phone: string;
  tier: ClientTier;
  followup_priority: FollowupPriority;
  notes: string;
  created_by: string;
  created_at: string;
}

export interface ClientWithStats extends Client {
  orders_count: number;
  total_sales: number;
  total_cost: number;
  total_profit: number;
  total_paid: number;
  total_remaining: number;
  last_order_date: string | null;
}

export interface Order {
  id: string; // ORD-0070
  client_id: string;
  client_name: string;
  order_date: string; // YYYY-MM-DD
  cost: number;
  needsCost?: boolean; // true when submitted by Employee and waiting for Admin to calculate cost
  total_sale: number;
  paid: number;
  remaining: number; // MAX(0, total_sale - paid)
  profit: number; // total_sale - cost
  invoice_id: string; // INV-0001
  photo_path: string; // relative path or compressed dataURL
  notes: string;
  created_by: string; // Employee name or ID
  created_by_id: string; // EMP-01
  created_at: string;
}

export interface Expense {
  id: string; // EXP-0001
  amount: number;
  note: string;
  created_at: string; // ISO datetime
  created_by: string;
}

export interface MaterialPrice {
  id: string; // MAT-0001
  material_name: string;
  thickness: string;
  sheet_dimensions: string;
  sheet_cost: number;
  retail_price: number;
  wholesale_price: number;
  cutting_rate: number;
  unit: string;
  notes: string;
  updated_at: string;
}

export type InvoiceStatus = 'مسددة' | 'مدفوعة جزئياً' | 'غير مسددة';

export interface Invoice {
  id: string; // INV-0001
  invoice_date: string;
  order_id: string;
  client_id: string;
  client_name: string;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  status: InvoiceStatus;
  notes: string;
}

export interface Payment {
  id: number;
  order_id: string;
  invoice_id: string;
  amount: number;
  paid_at: string;
  received_by: string;
  notes: string;
}

export interface OfflineQueueItem {
  queue_id: string;
  type: 'create_client' | 'create_order';
  created_at: string;
  employee_id: string;
  employee_name: string;
  payload: Record<string, unknown>;
}

export interface PricingItem {
  id: string; // PRC-0001
  name: string;
  retailUsd: number;
  wholesaleUsd: number;
  isOutOfStock: boolean;
  notes: string;
  updated_at: string;
}

export interface Supplier {
  id: string; // SUP-0001
  name: string;
  phone: string;
  linked_client_id?: string | null;
  notes: string;
  created_at: string;
}

export interface SupplierWithStats extends Supplier {
  bills_count: number;
  due_bills_count: number;
  total_amount: number;
  total_paid: number;
  total_remaining: number;
  last_bill_date: string | null;
}

export interface SupplierBill {
  id: string; // SB-0001
  supplier_id: string;
  supplier_name: string;
  bill_date: string; // YYYY-MM-DD
  total_amount: number;
  paid_amount: number;
  remaining_amount: number; // MAX(0, total_amount - paid_amount)
  notes: string;
  created_by: string;
  created_at: string;
}

export interface DatabaseSnapshot {
  version: number;
  server_url: string;
  counters: {
    client: number; // next number -> c-0001
    order: number; // next number -> ORD-0001
    invoice: number; // next number -> INV-0001
    material: number; // next number -> MAT-0001
    employee: number; // next number -> EMP-01
    payment: number; // auto-increment
    expense: number; // next number -> EXP-0001
    pricing: number; // next number -> PRC-0001
    supplier: number; // next number -> SUP-0001
    supplier_bill: number; // next number -> SB-0001
  };
  usdExchangeRate: number;
  hourlyRateUsd: number;
  hourlyRateNote: string;
  pricingItems: PricingItem[];
  employees: Employee[];
  clients: Client[];
  orders: Order[];
  materials_prices: MaterialPrice[];
  invoices: Invoice[];
  payments: Payment[];
  expenses: Expense[];
  suppliers: Supplier[];
  supplier_bills: SupplierBill[];
  offline_queue: OfflineQueueItem[];
}

export type AppMode = 'admin' | 'employee';

export type AdminTab =
  | 'add-order'
  | 'add-client'
  | 'client-profile'
  | 'records'
  | 'expenses'
  | 'suppliers'
  | 'pricing'
  | 'materials'
  | 'invoices'
  | 'kpis'
  | 'settings';

export type EmployeeTab = 'add-order' | 'add-client' | 'pricing' | 'sales-records' | 'suppliers';

export type AdminSyncMode = 'local' | 'remote';

export interface AdminRemoteConfig {
  mode: AdminSyncMode;
  remoteUrl: string;
}

export interface EmployeeServerConfig {
  mode: AdminSyncMode;
  remoteUrl: string;
  localUrl: string;
}

export interface PrintHtmlPayload {
  html: string;
  pdf?: boolean;
  landscape?: boolean;
  suggestedFileName?: string;
}

export interface PrintHtmlResult {
  ok: boolean;
  filePath?: string;
  canceled?: boolean;
  error?: string;
}

export interface GameHandle {
  state: {
    screen: string;
    score: number;
    lives: number;
    mode: AppMode;
    lockedMode: AppMode | null;
    adminSyncMode: AdminSyncMode;
    employeeSyncMode: AdminSyncMode;
    activeTab: string;
    clientsCount: number;
    ordersCount: number;
    expensesCount: number;
    suppliersCount: number;
    supplierBillsCount: number;
    dueSupplierBillsCount: number;
    pricingItemsCount: number;
    usdExchangeRate: number;
    pendingCostCount: number;
    unpaidInvoicesCount: number;
    offlineQueueCount: number;
    employeeOnline: boolean;
    player: { name: string; role: string };
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  setMode(mode: AppMode): void;
  setAdminTab(tab: AdminTab): void;
  setEmployeeTab(tab: EmployeeTab): void;
}

export interface ConnectedEmployee {
  id: string;
  name: string;
  connectedAt: string;
}

export interface PublicEmployeeInfo {
  id: string;
  name: string;
  role: EmployeeRole;
  is_active: boolean;
}

export interface DesktopServerInfo {
  running: boolean;
  mode?: string;
  isCloud?: boolean;
  port: number;
  localUrl: string;
  lanAddresses: string[];
  lanUrls: string[];
  dbFilePath: string;
  connectedEmployees: ConnectedEmployee[];
  error?: string;
}

declare global {
  interface Window {
    __LASER_CRM_MODE__?: AppMode;
    desktopApp?: {
      mode: AppMode;
      isElectron: boolean;
      platform: string;
      serverPort?: number;
      getServerInfo?: () => Promise<DesktopServerInfo | null>;
      printHtml?: (payload: PrintHtmlPayload) => Promise<PrintHtmlResult>;
    };
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get?<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set?<T>(key: string, value: T): Promise<T>;
        delete?(key: string): Promise<void>;
        clear?(): Promise<void>;
        keys?(): Promise<string[]>;
        onAutoSave?(
          callback: (
            reason: string
          ) => Record<string, unknown> | unknown | void | Promise<Record<string, unknown> | unknown | void>,
          options?: { intervalMs?: number; key?: string }
        ): () => void;
        getItem?(key: string): Promise<string | null> | string | null;
        setItem?(key: string, value: string): Promise<void> | void;
      };
      gamepad?: unknown;
      multiplayer?: unknown;
    };
  }
}
