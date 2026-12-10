import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, formatMoney } from '../utils';
import { printClientInvoicesList, printSupplierBillsList } from '../print';
import {
  openConfirmModal,
  openEditSupplierBillModal,
  openInvoicePreviewModal,
  openPaymentModal,
  openSupplierPaymentModal,
  showToast,
} from './modals';

let activeInvoiceSection: 'clients' | 'suppliers' = 'clients';
let invoiceFilter: 'all' | 'unpaid' | 'paid' = 'all';
let invoiceSearch = '';
let supplierBillFilter: 'all' | 'unpaid' | 'paid' = 'all';
let supplierBillSearch = '';

export function renderInvoicesView(
  container: HTMLElement,
  receivedBy: string,
  onOpenSuppliersTab?: () => void
): void {
  const db = store.getSnapshot();
  const allClientInvoices = db.invoices || [];
  const allSupplierBills = db.supplier_bills || [];

  const unpaidClientCount = allClientInvoices.filter((i) => i.remaining_amount > 0).length;
  const paidClientCount = allClientInvoices.length - unpaidClientCount;

  const unpaidSupplierCount = allSupplierBills.filter((b) => b.remaining_amount > 0).length;
  const paidSupplierCount = allSupplierBills.length - unpaidSupplierCount;

  const qClient = invoiceSearch.trim().toLowerCase();
  const filteredClientInvoices = allClientInvoices.filter((inv) => {
    if (invoiceFilter === 'unpaid' && inv.remaining_amount <= 0) return false;
    if (invoiceFilter === 'paid' && inv.remaining_amount > 0) return false;
    if (
      qClient &&
      !inv.id.toLowerCase().includes(qClient) &&
      !inv.order_id.toLowerCase().includes(qClient) &&
      !inv.client_name.toLowerCase().includes(qClient)
    ) {
      return false;
    }
    return true;
  });

  const qSup = supplierBillSearch.trim().toLowerCase();
  const filteredSupplierBills = allSupplierBills.filter((b) => {
    if (supplierBillFilter === 'unpaid' && b.remaining_amount <= 0) return false;
    if (supplierBillFilter === 'paid' && b.remaining_amount > 0) return false;
    if (
      qSup &&
      !b.id.toLowerCase().includes(qSup) &&
      !b.supplier_id.toLowerCase().includes(qSup) &&
      !b.supplier_name.toLowerCase().includes(qSup) &&
      !b.notes.toLowerCase().includes(qSup)
    ) {
      return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🧾 سجل الفواتير والسداد</h2>
          <p class="card-subtitle">تتلوّن الفواتير غير المسددة أو المدفوعة جزئياً بالأحمر الفاتح (<span class="code-id">#fde8e8</span>) وتعود للأبيض فور السداد الكامل</p>
        </div>
        <div class="mode-switcher" role="tablist" aria-label="نوع الفواتير">
          <button type="button" class="mode-btn ${activeInvoiceSection === 'clients' ? 'active' : ''}" data-inv-section="clients">
            👤 فواتير العملاء (<span class="num">${allClientInvoices.length}</span>)
            ${unpaidClientCount > 0 ? `<span class="tab-badge danger num">${unpaidClientCount}</span>` : ''}
          </button>
          <button type="button" class="mode-btn ${activeInvoiceSection === 'suppliers' ? 'active' : ''}" data-inv-section="suppliers">
            🚚 فواتير الموردين (<span class="num">${allSupplierBills.length}</span>)
            ${unpaidSupplierCount > 0 ? `<span class="tab-badge danger num">${unpaidSupplierCount}</span>` : ''}
          </button>
        </div>
      </div>

      ${
        activeInvoiceSection === 'clients'
          ? `
        <div class="filter-bar" style="justify-content:space-between;">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <input type="text" id="inv-search" class="form-input" style="max-width:280px;" placeholder="بحث برقم الفاتورة أو الطلب أو العميل..." value="${escapeHtml(invoiceSearch)}" />
            <button type="button" class="filter-pill ${invoiceFilter === 'all' ? 'active' : ''}" data-ifilter="all">الكل (${allClientInvoices.length})</button>
            <button type="button" class="filter-pill ${invoiceFilter === 'unpaid' ? 'active' : ''}" data-ifilter="unpaid">غير مسددة (${unpaidClientCount})</button>
            <button type="button" class="filter-pill ${invoiceFilter === 'paid' ? 'active' : ''}" data-ifilter="paid">مسددة (${paidClientCount})</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" id="inv-print-list-btn" class="btn btn-secondary btn-sm">🖨️ طباعة الفواتير</button>
            <button type="button" id="inv-pdf-list-btn" class="btn btn-primary btn-sm">📄 تصدير PDF</button>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>رقم الفاتورة</th>
                <th>التاريخ</th>
                <th>رقم الطلب</th>
                <th>العميل</th>
                <th>الإجمالي</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>الحالة</th>
                <th>الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredClientInvoices.length === 0
                  ? '<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد فواتير عملاء مطابقة</td></tr>'
                  : filteredClientInvoices
                      .map(
                        (inv) => `
                  <tr class="${inv.remaining_amount > 0 ? 'debt-highlight' : ''}">
                    <td><span class="code-id">${escapeHtml(inv.id)}</span></td>
                    <td class="num">${escapeHtml(inv.invoice_date)}</td>
                    <td><span class="code-id">${escapeHtml(inv.order_id)}</span></td>
                    <td><strong>${escapeHtml(inv.client_name)}</strong></td>
                    <td class="num" style="font-weight:700;">${formatMoney(inv.total_amount)}</td>
                    <td class="num" style="color:var(--success);">${formatMoney(inv.paid_amount)}</td>
                    <td class="num" style="font-weight:800; color:${inv.remaining_amount > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(inv.remaining_amount)}</td>
                    <td>
                      <span class="badge ${inv.remaining_amount > 0 ? (inv.paid_amount > 0 ? 'badge-amber' : 'badge-red') : 'badge-green'}">
                        ${escapeHtml(inv.status)}
                      </span>
                    </td>
                    <td>
                      <div style="display:flex; gap:6px; flex-wrap:wrap;">
                        ${
                          inv.remaining_amount > 0
                            ? `<button type="button" class="btn btn-danger btn-sm" data-pay-inv="${escapeHtml(inv.order_id)}">تسجيل دفعة</button>`
                            : ''
                        }
                        <button type="button" class="btn btn-secondary btn-sm" data-preview-inv="${escapeHtml(inv.id)}">معاينة / طباعة</button>
                      </div>
                    </td>
                  </tr>
                `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      `
          : `
        <div class="filter-bar" style="justify-content:space-between;">
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <input type="text" id="inv-sb-search" class="form-input" style="max-width:240px;" placeholder="بحث برقم الفاتورة أو المورد..." value="${escapeHtml(supplierBillSearch)}" />
            <button type="button" class="filter-pill ${supplierBillFilter === 'all' ? 'active' : ''}" data-sbfilter="all">الكل (${allSupplierBills.length})</button>
            <button type="button" class="filter-pill ${supplierBillFilter === 'unpaid' ? 'active' : ''}" data-sbfilter="unpaid">مستحقة / غير مسددة (${unpaidSupplierCount})</button>
            <button type="button" class="filter-pill ${supplierBillFilter === 'paid' ? 'active' : ''}" data-sbfilter="paid">مسددة (${paidSupplierCount})</button>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" id="inv-sb-print-btn" class="btn btn-secondary btn-sm">🖨️ طباعة</button>
            <button type="button" id="inv-sb-pdf-btn" class="btn btn-primary btn-sm">📄 تصدير PDF</button>
            ${
              onOpenSuppliersTab
                ? '<button type="button" id="inv-go-suppliers-btn" class="btn btn-success btn-sm">➕ إضافة مورد أو فاتورة</button>'
                : ''
            }
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>رقم الفاتورة</th>
                <th>التاريخ</th>
                <th>المورد</th>
                <th>الإجمالي</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>الحالة</th>
                <th>ملاحظات</th>
                <th>الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredSupplierBills.length === 0
                  ? '<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد فواتير موردين مطابقة</td></tr>'
                  : filteredSupplierBills
                      .map((b) => {
                        const statusLabel =
                          b.remaining_amount <= 0
                            ? 'مسددة'
                            : b.paid_amount > 0
                            ? 'مدفوعة جزئياً'
                            : 'غير مسددة';
                        const badgeCls =
                          b.remaining_amount <= 0
                            ? 'badge-green'
                            : b.paid_amount > 0
                            ? 'badge-amber'
                            : 'badge-red';
                        return `
                          <tr class="${b.remaining_amount > 0 ? 'debt-highlight' : ''}">
                            <td><span class="code-id">${escapeHtml(b.id)}</span></td>
                            <td class="num">${escapeHtml(b.bill_date)}</td>
                            <td>
                              <strong>${escapeHtml(b.supplier_name)}</strong>
                              <span class="code-id" style="color:var(--text-muted); margin-right:4px;">${escapeHtml(b.supplier_id)}</span>
                            </td>
                            <td class="num" style="font-weight:700;">${formatMoney(b.total_amount)}</td>
                            <td class="num" style="color:var(--success);">${formatMoney(b.paid_amount)}</td>
                            <td class="num" style="font-weight:800; color:${b.remaining_amount > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(b.remaining_amount)}</td>
                            <td><span class="badge ${badgeCls}">${statusLabel}</span></td>
                            <td style="max-width:190px; color:var(--text-secondary);">${b.notes ? escapeHtml(b.notes) : '—'}</td>
                            <td>
                              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                                ${
                                  b.remaining_amount > 0
                                    ? `<button type="button" class="btn btn-danger btn-sm" data-inv-pay-sb="${escapeHtml(b.id)}">تسجيل دفعة</button>`
                                    : ''
                                }
                                <button type="button" class="btn btn-secondary btn-sm" data-inv-edit-sb="${escapeHtml(b.id)}">تعديل</button>
                                <button type="button" class="btn btn-danger btn-sm" data-inv-del-sb="${escapeHtml(b.id)}">حذف</button>
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      `
      }
    </div>
  `;

  container.querySelectorAll('[data-inv-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSec = (btn as HTMLElement).dataset.invSection as 'clients' | 'suppliers';
      if (nextSec && nextSec !== activeInvoiceSection) {
        soundEngine.click();
        activeInvoiceSection = nextSec;
        renderInvoicesView(container, receivedBy, onOpenSuppliersTab);
      }
    });
  });

  // Client invoices listeners
  const searchInput = container.querySelector('#inv-search') as HTMLInputElement | null;
  searchInput?.addEventListener('input', () => {
    invoiceSearch = searchInput.value;
    renderInvoicesView(container, receivedBy, onOpenSuppliersTab);
    const next = container.querySelector('#inv-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-ifilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      invoiceFilter = (btn as HTMLElement).dataset.ifilter as typeof invoiceFilter;
      renderInvoicesView(container, receivedBy, onOpenSuppliersTab);
    });
  });

  container.querySelectorAll('[data-pay-inv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = (btn as HTMLElement).dataset.payInv;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) openPaymentModal(ord, receivedBy);
    });
  });

  container.querySelectorAll('[data-preview-inv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const invId = (btn as HTMLElement).dataset.previewInv;
      const inv = store.getSnapshot().invoices.find((i) => i.id === invId);
      if (inv) openInvoicePreviewModal(inv);
    });
  });

  const handlePrintClientList = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const filterLabel =
      invoiceFilter === 'unpaid'
        ? 'الفواتير غير المسددة'
        : invoiceFilter === 'paid'
        ? 'الفواتير المسددة'
        : 'جميع فواتير العملاء';
    const res = await printClientInvoicesList(filteredClientInvoices, filterLabel, action);
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(action === 'pdf' ? 'تم تصدير سجل فواتير العملاء بصيغة PDF' : 'تم إرسال سجل الفواتير للطباعة', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير سجل الفواتير', 'danger');
    }
  };
  container.querySelector('#inv-print-list-btn')?.addEventListener('click', () => {
    void handlePrintClientList('print');
  });
  container.querySelector('#inv-pdf-list-btn')?.addEventListener('click', () => {
    void handlePrintClientList('pdf');
  });

  // Supplier bills listeners
  const handlePrintSupplierList = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const filterLabel =
      supplierBillFilter === 'unpaid'
        ? 'فواتير الموردين المستحقة'
        : supplierBillFilter === 'paid'
        ? 'فواتير الموردين المسددة'
        : 'جميع فواتير الموردين';
    const res = await printSupplierBillsList(filteredSupplierBills, filterLabel, action);
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(action === 'pdf' ? 'تم تصدير فواتير الموردين بصيغة PDF' : 'تم إرسال فواتير الموردين للطباعة', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير فواتير الموردين', 'danger');
    }
  };
  container.querySelector('#inv-sb-print-btn')?.addEventListener('click', () => {
    void handlePrintSupplierList('print');
  });
  container.querySelector('#inv-sb-pdf-btn')?.addEventListener('click', () => {
    void handlePrintSupplierList('pdf');
  });
  const sbSearchInput = container.querySelector('#inv-sb-search') as HTMLInputElement | null;
  sbSearchInput?.addEventListener('input', () => {
    supplierBillSearch = sbSearchInput.value;
    renderInvoicesView(container, receivedBy, onOpenSuppliersTab);
    const next = container.querySelector('#inv-sb-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-sbfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      supplierBillFilter = (btn as HTMLElement).dataset.sbfilter as typeof supplierBillFilter;
      renderInvoicesView(container, receivedBy, onOpenSuppliersTab);
    });
  });

  container.querySelector('#inv-go-suppliers-btn')?.addEventListener('click', () => {
    soundEngine.click();
    onOpenSuppliersTab?.();
  });

  container.querySelectorAll('[data-inv-pay-sb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const billId = (btn as HTMLElement).dataset.invPaySb;
      const bill = (store.getSnapshot().supplier_bills || []).find((b) => b.id === billId);
      if (bill) openSupplierPaymentModal(bill, receivedBy);
    });
  });

  container.querySelectorAll('[data-inv-edit-sb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const billId = (btn as HTMLElement).dataset.invEditSb;
      const bill = (store.getSnapshot().supplier_bills || []).find((b) => b.id === billId);
      if (bill) openEditSupplierBillModal(bill);
    });
  });

  container.querySelectorAll('[data-inv-del-sb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const billId = (btn as HTMLElement).dataset.invDelSb;
      const bill = (store.getSnapshot().supplier_bills || []).find((b) => b.id === billId);
      if (!bill) return;
      openConfirmModal({
        title: 'تأكيد حذف فاتورة المورد',
        message: `هل أنت متأكد من حذف الفاتورة ${bill.id} للمورد ${bill.supplier_name}؟`,
        confirmLabel: 'حذف الفاتورة',
        onConfirm: () => {
          const res = store.deleteSupplierBill(bill.id);
          if (!res.ok) {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف الفاتورة', 'danger');
            return;
          }
          soundEngine.warning();
          showToast(`تم حذف فاتورة المورد ${bill.id}`, 'warning');
        },
      });
    });
  });
}
