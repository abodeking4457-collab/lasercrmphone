import { AdminTab } from '../types';
import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, formatMoney } from '../utils';
import { renderAddOrderView } from './tabAddOrder';
import { renderAddClientView } from './tabAddClient';
import { renderClientProfileView } from './tabClientProfile';
import { renderRecordsView } from './tabRecords';
import { renderExpensesView } from './tabExpenses';
import { renderAdminSuppliersView } from './tabSuppliers';
import { renderAdminPricingView } from './tabPricing';
import { renderMaterialsView } from './tabMaterials';
import { renderInvoicesView } from './tabInvoices';
import { renderKpisView } from './tabKpis';
import { renderSettingsView } from './tabSettings';
import { openEditOrderModal, openInvoicePreviewModal } from './modals';

export interface AdminAppState {
  activeTab: AdminTab;
  selectedClientId: string | null;
  preselectedOrderClientId: string | null;
}

const ADMIN_TABS: { id: AdminTab; label: string; icon: string }[] = [
  { id: 'add-order', label: 'إضافة طلب', icon: '➕' },
  { id: 'add-client', label: 'إضافة عميل', icon: '👤' },
  { id: 'client-profile', label: 'ملف العميل', icon: '🗂️' },
  { id: 'records', label: 'سجل العملاء والطلبات', icon: '📋' },
  { id: 'expenses', label: 'المصاريف', icon: '💸' },
  { id: 'suppliers', label: 'الموردين', icon: '🚚' },
  { id: 'pricing', label: 'التسعير', icon: '💲' },
  { id: 'materials', label: 'أسعار المواد', icon: '🪵' },
  { id: 'invoices', label: 'الفواتير', icon: '🧾' },
  { id: 'kpis', label: 'المؤشرات الرئيسية', icon: '📊' },
  { id: 'settings', label: 'الإعدادات والمزامنة', icon: '⚙️' },
];

export function renderAdminApp(
  container: HTMLElement,
  state: AdminAppState,
  onStateChange: () => void
): void {
  const db = store.getSnapshot();
  const unpaidCount = db.invoices.filter((i) => i.remaining_amount > 0).length;
  const dueSupplierBillsCount = store.getDueSupplierBills().length;
  const suppliersCount = (db.suppliers || []).length;
  const pendingCostOrders = store.getPendingCostOrders();
  const expensesCount = (db.expenses || []).length;

  container.innerHTML = `
    <div class="global-search-bar">
      <div class="global-search-wrap">
        <span class="search-icon">🔍</span>
        <input
          type="text"
          id="admin-global-search"
          class="global-search-input"
          placeholder="بحث شامل: اسم العميل، المورد (SUP-0001)، رقم الطلب (ORD-0001)، أو الفاتورة..."
          autocomplete="off"
        />
        <div id="admin-global-results" class="global-search-dropdown" style="display:none;"></div>
      </div>
      <div style="display:flex; align-items:center; gap:10px; font-size:14.5px; color:var(--text-secondary);">
        <span>العملاء: <strong class="num">${db.clients.length}</strong></span>
        <span>|</span>
        <span>الطلبات: <strong class="num">${db.orders.length}</strong></span>
        <span>|</span>
        <span style="color:${unpaidCount > 0 ? 'var(--danger)' : 'var(--success)'}; font-weight:700;">فواتير غير مسددة: <strong class="num">${unpaidCount}</strong></span>
      </div>
    </div>

    <nav class="tabs-nav" aria-label="تبويبات الإدارة">
      ${ADMIN_TABS.map((t) => {
        const badge =
          t.id === 'invoices' && unpaidCount + dueSupplierBillsCount > 0
            ? `<span class="tab-badge danger num">${unpaidCount + dueSupplierBillsCount}</span>`
            : t.id === 'suppliers' && dueSupplierBillsCount > 0
            ? `<span class="tab-badge danger num" title="فواتير موردين مستحقة">${dueSupplierBillsCount}</span>`
            : t.id === 'suppliers' && suppliersCount > 0
            ? `<span class="tab-badge num">${suppliersCount}</span>`
            : t.id === 'records' && pendingCostOrders.length > 0
            ? `<span class="tab-badge warning num" title="طلبات بانتظار حساب التكلفة">⚠️ ${pendingCostOrders.length}</span>`
            : t.id === 'records'
            ? `<span class="tab-badge num">${db.orders.length}</span>`
            : t.id === 'expenses' && expensesCount > 0
            ? `<span class="tab-badge num">${expensesCount}</span>`
            : '';
        return `
          <button type="button" class="tab-btn ${state.activeTab === t.id ? 'active' : ''}" data-admin-tab="${t.id}">
            <span>${t.icon}</span>
            <span>${t.label}</span>
            ${badge}
          </button>
        `;
      }).join('')}
    </nav>

    ${
      pendingCostOrders.length > 0
        ? `
      <div class="pending-cost-banner" id="admin-pending-cost-banner" role="alert">
        <div class="pending-cost-title">
          <span>🔔</span>
          <span>تنبيه: يوجد <strong class="num">${pendingCostOrders.length}</strong> طلب وارد من الموظف بانتظار حساب وتسجيل التكلفة</span>
        </div>
        <div class="pending-cost-actions">
          ${pendingCostOrders
            .slice(0, 3)
            .map(
              (o) =>
                `<button type="button" class="btn btn-warning btn-sm" data-quick-set-cost="${escapeHtml(o.id)}">🧮 حساب تكلفة <span class="code-id" style="color:#fff;">${escapeHtml(o.id)}</span> (${escapeHtml(o.client_name)})</button>`
            )
            .join('')}
          ${
            pendingCostOrders.length > 3
              ? `<button type="button" class="btn btn-secondary btn-sm" id="view-all-pending-cost-btn">عرض الكل (${pendingCostOrders.length})</button>`
              : ''
          }
        </div>
      </div>
    `
        : ''
    }

    <main class="main-content" id="admin-tab-body"></main>
  `;

  // Wire pending cost quick buttons
  container.querySelectorAll('[data-quick-set-cost]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = (btn as HTMLElement).dataset.quickSetCost;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) {
        openEditOrderModal(ord);
      }
    });
  });

  container.querySelector('#view-all-pending-cost-btn')?.addEventListener('click', () => {
    soundEngine.click();
    state.activeTab = 'records';
    onStateChange();
  });

  // Wire tab buttons
  container.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = (btn as HTMLElement).dataset.adminTab as AdminTab;
      if (tab && tab !== state.activeTab) {
        soundEngine.click();
        state.activeTab = tab;
        onStateChange();
      }
    });
  });

  // Wire global search
  const searchInput = container.querySelector('#admin-global-search') as HTMLInputElement;
  const resultsBox = container.querySelector('#admin-global-results') as HTMLElement;

  const updateGlobalSearch = () => {
    const q = searchInput.value.trim().toLowerCase();
    if (!q) {
      resultsBox.style.display = 'none';
      resultsBox.innerHTML = '';
      return;
    }

    const clientMatches = store
      .getClientsWithStats()
      .filter((c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || c.phone.includes(q))
      .slice(0, 5);

    const orderMatches = db.orders
      .filter((o) => o.id.toLowerCase().includes(q) || o.client_name.toLowerCase().includes(q))
      .slice(0, 4);

    const invoiceMatches = db.invoices
      .filter((i) => i.id.toLowerCase().includes(q) || i.order_id.toLowerCase().includes(q))
      .slice(0, 4);

    const supplierMatches = store
      .getSuppliersWithStats()
      .filter((s) => s.name.toLowerCase().includes(q) || s.id.toLowerCase().includes(q) || s.phone.includes(q))
      .slice(0, 4);

    const supplierBillMatches = (db.supplier_bills || [])
      .filter((b) => b.id.toLowerCase().includes(q) || b.supplier_name.toLowerCase().includes(q))
      .slice(0, 3);

    const items: string[] = [];

    for (const c of clientMatches) {
      items.push(`
        <button type="button" class="search-result-item ${c.total_remaining > 0 ? 'debt-highlight' : ''}" data-gs-client="${escapeHtml(c.id)}">
          <div>
            <strong>${escapeHtml(c.name)}</strong>
            <span class="code-id" style="margin-right:6px;">${escapeHtml(c.id)}</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            ${c.total_remaining > 0 ? `<span class="badge badge-red num">متبقي ${formatMoney(c.total_remaining)}</span>` : ''}
            <span class="search-result-type">عميل</span>
          </div>
        </button>
      `);
    }

    for (const s of supplierMatches) {
      items.push(`
        <button type="button" class="search-result-item ${s.total_remaining > 0 ? 'debt-highlight' : ''}" data-gs-supplier="${escapeHtml(s.id)}">
          <div>
            <strong>${escapeHtml(s.name)}</strong>
            <span class="code-id" style="margin-right:6px;">${escapeHtml(s.id)}</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            ${s.total_remaining > 0 ? `<span class="badge badge-red num">مستحق ${formatMoney(s.total_remaining)}</span>` : ''}
            <span class="search-result-type">مورد</span>
          </div>
        </button>
      `);
    }

    for (const o of orderMatches) {
      items.push(`
        <button type="button" class="search-result-item ${o.remaining > 0 ? 'debt-highlight' : ''}" data-gs-order-client="${escapeHtml(o.client_id)}">
          <div>
            <span class="code-id">${escapeHtml(o.id)}</span> — ${escapeHtml(o.client_name)}
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="num">${formatMoney(o.total_sale)}</span>
            <span class="search-result-type">طلب</span>
          </div>
        </button>
      `);
    }

    for (const inv of invoiceMatches) {
      items.push(`
        <button type="button" class="search-result-item ${inv.remaining_amount > 0 ? 'debt-highlight' : ''}" data-gs-invoice="${escapeHtml(inv.id)}">
          <div>
            <span class="code-id">${escapeHtml(inv.id)}</span> — ${escapeHtml(inv.client_name)}
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="badge ${inv.remaining_amount > 0 ? 'badge-red' : 'badge-green'}">${escapeHtml(inv.status)}</span>
            <span class="search-result-type">فاتورة</span>
          </div>
        </button>
      `);
    }

    for (const sb of supplierBillMatches) {
      items.push(`
        <button type="button" class="search-result-item ${sb.remaining_amount > 0 ? 'debt-highlight' : ''}" data-gs-supplier="${escapeHtml(sb.supplier_id)}">
          <div>
            <span class="code-id">${escapeHtml(sb.id)}</span> — ${escapeHtml(sb.supplier_name)}
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="badge ${sb.remaining_amount > 0 ? 'badge-red' : 'badge-green'} num">${sb.remaining_amount > 0 ? `متبقي ${formatMoney(sb.remaining_amount)}` : 'مسددة'}</span>
            <span class="search-result-type">فاتورة مورد</span>
          </div>
        </button>
      `);
    }

    if (items.length === 0) {
      resultsBox.innerHTML = '<div style="padding:12px; text-align:center; color:var(--text-muted);">لا توجد نتائج مطابقة</div>';
    } else {
      resultsBox.innerHTML = items.join('');
    }
    resultsBox.style.display = 'block';

    resultsBox.querySelectorAll('[data-gs-client]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedClientId = (el as HTMLElement).dataset.gsClient || null;
        state.activeTab = 'client-profile';
        resultsBox.style.display = 'none';
        onStateChange();
      });
    });

    resultsBox.querySelectorAll('[data-gs-supplier]').forEach((el) => {
      el.addEventListener('click', () => {
        state.activeTab = 'suppliers';
        resultsBox.style.display = 'none';
        onStateChange();
      });
    });

    resultsBox.querySelectorAll('[data-gs-order-client]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedClientId = (el as HTMLElement).dataset.gsOrderClient || null;
        state.activeTab = 'client-profile';
        resultsBox.style.display = 'none';
        onStateChange();
      });
    });

    resultsBox.querySelectorAll('[data-gs-invoice]').forEach((el) => {
      el.addEventListener('click', () => {
        const invId = (el as HTMLElement).dataset.gsInvoice;
        const inv = store.getSnapshot().invoices.find((i) => i.id === invId);
        resultsBox.style.display = 'none';
        if (inv) openInvoicePreviewModal(inv);
      });
    });
  };

  searchInput.addEventListener('input', updateGlobalSearch);
  searchInput.addEventListener('blur', () => {
    setTimeout(() => {
      resultsBox.style.display = 'none';
    }, 180);
  });

  // Render active tab body
  const body = container.querySelector('#admin-tab-body') as HTMLElement;
  switch (state.activeTab) {
    case 'add-order':
      renderAddOrderView(body, {
        preselectedClientId: state.preselectedOrderClientId,
        createdBy: 'المدير',
        createdById: 'EMP-01',
        isEmployeeApp: false,
        onOrderSaved: () => {
          state.preselectedOrderClientId = null;
        },
      });
      break;
    case 'add-client':
      renderAddClientView(body, {
        createdBy: 'المدير',
        createdById: 'EMP-01',
        isEmployeeApp: false,
        onClientSaved: (clientId) => {
          if (clientId) {
            state.selectedClientId = clientId;
          }
        },
        onOpenExistingClient: (clientId) => {
          state.selectedClientId = clientId;
          state.activeTab = 'client-profile';
          onStateChange();
        },
      });
      break;
    case 'client-profile':
      renderClientProfileView(body, {
        selectedClientId: state.selectedClientId,
        receivedBy: 'المدير',
        onSelectClient: (clientId) => {
          state.selectedClientId = clientId;
          onStateChange();
        },
        onNewOrderForClient: (clientId) => {
          state.preselectedOrderClientId = clientId;
          state.activeTab = 'add-order';
          onStateChange();
        },
        onClientDeleted: (clientId) => {
          if (state.selectedClientId === clientId) {
            state.selectedClientId = null;
          }
          if (state.preselectedOrderClientId === clientId) {
            state.preselectedOrderClientId = null;
          }
        },
      });
      break;
    case 'records':
      renderRecordsView(body, {
        receivedBy: 'المدير',
        onOpenClientProfile: (clientId) => {
          state.selectedClientId = clientId;
          state.activeTab = 'client-profile';
          onStateChange();
        },
        onClientDeleted: (clientId) => {
          if (state.selectedClientId === clientId) {
            state.selectedClientId = null;
          }
          if (state.preselectedOrderClientId === clientId) {
            state.preselectedOrderClientId = null;
          }
        },
      });
      break;
    case 'expenses':
      renderExpensesView(body);
      break;
    case 'suppliers':
      renderAdminSuppliersView(body, {
        onOpenClientProfile: (clientId) => {
          state.selectedClientId = clientId;
          state.activeTab = 'client-profile';
          onStateChange();
        },
      });
      break;
    case 'pricing':
      renderAdminPricingView(body);
      break;
    case 'materials':
      renderMaterialsView(body);
      break;
    case 'invoices':
      renderInvoicesView(body, 'المدير', () => {
        state.activeTab = 'suppliers';
        onStateChange();
      });
      break;
    case 'kpis':
      renderKpisView(body);
      break;
    case 'settings':
      renderSettingsView(body);
      break;
  }
}
