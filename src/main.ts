import { AdminTab, AppMode, EmployeeTab } from './types';
import { store } from './store';
import { isElectronAdmin } from './network';
import { soundEngine } from './audio';
import { renderAdminApp, AdminAppState } from './views/adminApp';
import { renderEmployeeApp, EmployeeAppState } from './views/employeeApp';
import { showToast } from './views/modals';

function detectLockedMode(): AppMode | null {
  if (typeof window === 'undefined') return null;

  const globalMode = window.__LASER_CRM_MODE__ ?? window.desktopApp?.mode;
  if (globalMode === 'admin' || globalMode === 'employee') {
    return globalMode;
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get('app')?.toLowerCase();
    if (q === 'admin' || q === 'employee') {
      return q;
    }
  } catch {
    // ignore URL parsing issues
  }

  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'admin' || hash === 'employee') {
    return hash;
  }

  return null;
}

const lockedMode: AppMode | null = detectLockedMode();
let currentMode: AppMode = lockedMode ?? 'admin';

const adminState: AdminAppState = {
  activeTab: 'add-order', // Default screen on boot: Add Order (NOT KPIs)
  selectedClientId: null,
  preselectedOrderClientId: null,
};

const employeeState: EmployeeAppState = {
  loggedInEmployee: null,
  activeTab: 'add-order', // Default screen on boot: Add Order
  preselectedClientId: null,
};

function syncWindowGameHandle(): void {
  const db = store.getSnapshot();
  const summary = store.getFinancialSummary();
  const unpaidInvoices = db.invoices.filter((i) => i.remaining_amount > 0).length;
  const dueSupplierBillsCount = store.getDueSupplierBills().length;
  const pendingCostCount = store.getPendingCostOrders().length;

  window.game = {
    state: {
      screen: 'playing',
      score: Math.round(summary.netProfit),
      lives: 1,
      mode: currentMode,
      lockedMode,
      adminSyncMode: store.adminSyncMode,
      employeeSyncMode: store.employeeSyncMode,
      activeTab: currentMode === 'admin' ? adminState.activeTab : employeeState.activeTab,
      clientsCount: db.clients.length,
      ordersCount: db.orders.length,
      expensesCount: (db.expenses || []).length,
      suppliersCount: (db.suppliers || []).length,
      supplierBillsCount: (db.supplier_bills || []).length,
      dueSupplierBillsCount,
      pricingItemsCount: (db.pricingItems || []).length,
      usdExchangeRate: db.usdExchangeRate || 15000,
      pendingCostCount,
      unpaidInvoicesCount: unpaidInvoices,
      offlineQueueCount: db.offline_queue.length,
      employeeOnline: store.employeeOnline,
      player:
        currentMode === 'admin'
          ? { name: 'المدير', role: 'admin' }
          : {
              name: employeeState.loggedInEmployee?.name || 'غير مسجل',
              role: 'employee',
            },
    },
    sim(_seconds: number) {
      // Reactive CRM app has no frame simulation loop; keep handle responsive
      syncWindowGameHandle();
    },
    pause() {},
    resume() {},
    setMode(mode: AppMode) {
      if (lockedMode && mode !== lockedMode) return;
      currentMode = mode;
      renderApp();
    },
    setAdminTab(tab: AdminTab) {
      if (lockedMode === 'employee') return;
      currentMode = 'admin';
      adminState.activeTab = tab;
      renderApp();
    },
    setEmployeeTab(tab: EmployeeTab) {
      if (lockedMode === 'admin') return;
      currentMode = 'employee';
      employeeState.activeTab = tab;
      renderApp();
    },
  };
}

function renderApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const db = store.getSnapshot();
  const queueCount = db.offline_queue.length;
  const muted = soundEngine.isMuted();
  const musicOn = soundEngine.isMusicEnabled();

  if (lockedMode === 'admin') {
    document.title = 'LASER CRM Admin — تطبيق الإدارة';
  } else if (lockedMode === 'employee') {
    document.title = 'LASER CRM Employee — تطبيق الموظف';
  }

  const brandTitle =
    lockedMode === 'admin'
      ? 'LASER CRM Admin'
      : lockedMode === 'employee'
      ? 'LASER CRM Employee'
      : 'LASER CRM Desktop';

  const brandSubtitle =
    lockedMode === 'admin'
      ? 'تطبيق الإدارة المستقل — ورشة ومطبعة الليزر'
      : lockedMode === 'employee'
      ? 'تطبيق الموظف المستقل — إدخال الطلبات والعملاء'
      : 'نظام ورشة ومطبعة الليزر المتزامن';

  const centerHeaderHtml = lockedMode
    ? `
      <div class="mode-switcher" aria-label="نسخة التطبيق المستقلة">
        <span class="mode-btn active" style="cursor:default;">
          ${lockedMode === 'admin' ? '🖥️ تطبيق الإدارة المستقل (Admin)' : '🧑‍💻 تطبيق الموظف المستقل (Employee)'}
          ${lockedMode === 'employee' && queueCount > 0 ? `<span class="tab-badge danger num">${queueCount}</span>` : ''}
        </span>
      </div>
    `
    : `
      <div class="mode-switcher" role="tablist" aria-label="التبديل بين تطبيقي الإدارة والموظف">
        <button type="button" id="switch-admin-btn" class="mode-btn ${currentMode === 'admin' ? 'active' : ''}">
          🖥️ تطبيق الإدارة (Admin)
        </button>
        <button type="button" id="switch-employee-btn" class="mode-btn ${currentMode === 'employee' ? 'active' : ''}">
          🧑‍💻 تطبيق الموظف (Employee)
          ${queueCount > 0 ? `<span class="tab-badge danger num">${queueCount}</span>` : ''}
        </button>
      </div>
    `;

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-brand">
        <div class="brand-logo" aria-hidden="true">⚡</div>
        <div class="brand-text">
          <h1>${brandTitle}</h1>
          <span>${brandSubtitle}</span>
        </div>
      </div>

      ${centerHeaderHtml}

      <div class="topbar-actions">
        <div class="sync-pill ${(currentMode === 'employee' ? store.employeeOnline : store.adminOnline) ? 'online' : 'offline'}">
          <span class="sync-dot"></span>
          <span>${
            currentMode === 'employee'
              ? store.employeeOnline
                ? /^https:\/\//i.test(db.server_url)
                  ? '☁️ متصل بالسحابة'
                  : 'متصل بالخادم'
                : queueCount > 0
                ? `غير متصل بالخادم (${queueCount} بالانتظار)`
                : 'غير متصل بالخادم'
              : store.isAdminRemoteActive()
              ? store.adminOnline
                ? `☁️ سحابي متصل (${store.connectedEmployees.length} موظف)`
                : '☁️ السحابة غير متصلة'
              : isElectronAdmin()
              ? store.adminOnline
                ? `الخادم المحلي متصل (${store.connectedEmployees.length} موظف)`
                : 'الخادم المحلي متوقف'
              : 'الوضع المحلي (المتصفح)'
          }</span>
        </div>

        <button type="button" id="toggle-music-btn" class="icon-btn ${musicOn && !muted ? 'active' : ''}" title="موسيقى هادئة للورشة">
          ${musicOn && !muted ? '🎵 موسيقى: تعمل' : '🎵 موسيقى'}
        </button>

        <button type="button" id="toggle-mute-btn" class="icon-btn ${muted ? '' : 'active'}" title="أصوات التنبيهات">
          ${muted ? '🔇 صامت' : '🔊 الأصوات'}
        </button>
      </div>
    </header>
    <div id="workspace-root" style="display:flex; flex-direction:column; flex:1;"></div>
  `;

  if (!lockedMode) {
    root.querySelector('#switch-admin-btn')?.addEventListener('click', () => {
      if (currentMode !== 'admin') {
        soundEngine.click();
        currentMode = 'admin';
        renderApp();
      }
    });

    root.querySelector('#switch-employee-btn')?.addEventListener('click', () => {
      if (currentMode !== 'employee') {
        soundEngine.click();
        currentMode = 'employee';
        renderApp();
        const activeEmpUrl =
          store.employeeSyncMode === 'remote' ? store.employeeRemoteUrl : store.employeeLocalUrl;
        if (!employeeState.loggedInEmployee && store.loginServerStatus === 'idle' && activeEmpUrl.trim()) {
          void store.checkEmployeeServerConnection(activeEmpUrl);
        }
      }
    });
  }

  root.querySelector('#toggle-mute-btn')?.addEventListener('click', () => {
    soundEngine.toggleMute();
    renderApp();
  });

  root.querySelector('#toggle-music-btn')?.addEventListener('click', () => {
    soundEngine.toggleMusic();
    renderApp();
  });

  const workspace = root.querySelector('#workspace-root') as HTMLElement;
  if (currentMode === 'admin') {
    renderAdminApp(workspace, adminState, () => renderApp());
  } else {
    renderEmployeeApp(workspace, employeeState, () => renderApp());
  }

  syncWindowGameHandle();
}

function boot(): void {
  store.subscribe(() => renderApp());
  store.onForcedLogout((reason) => {
    if (employeeState.loggedInEmployee) {
      employeeState.loggedInEmployee = null;
      soundEngine.warning();
      showToast(reason || 'تم إيقاف حسابك من قبل الإدارة وتم تسجيل خروجك فوراً', 'danger');
      renderApp();
    }
  });
  renderApp();
  void store.hydrate();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
