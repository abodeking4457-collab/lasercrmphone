import { store } from '../store';
import { soundEngine } from '../audio';
import {
  downloadCSV,
  escapeHtml,
  formatMoney,
  parseNumberInput,
  todayISO,
} from '../utils';
import {
  openConfirmModal,
  openEditSupplierBillModal,
  openEditSupplierModal,
  openSupplierPaymentModal,
  showToast,
} from './modals';

let supplierFilter: 'all' | 'due' | 'settled' = 'all';
let supplierSearch = '';
let billFilter: 'all' | 'due' | 'settled' = 'all';
let billSearch = '';
let selectedSupplierFilterId: string | null = null;
let preselectedBillSupplierId: string | null = null;

function billStatusBadge(total: number, paid: number, remaining: number): { label: string; cls: string } {
  if (remaining <= 0) return { label: 'مسددة', cls: 'badge-green' };
  if (paid > 0 && paid < total) return { label: 'مدفوعة جزئياً', cls: 'badge-amber' };
  return { label: 'غير مسددة', cls: 'badge-red' };
}

export function renderAdminSuppliersView(
  container: HTMLElement,
  options?: {
    onOpenClientProfile?: (clientId: string) => void;
  }
): void {
  const db = store.getSnapshot();
  const summary = store.getSupplierSummary();
  const allSuppliers = store.getSuppliersWithStats();
  const allBills = db.supplier_bills || [];
  const clients = db.clients || [];

  const nextSupplierId = store.getNextSupplierId();
  const nextBillId = store.getNextSupplierBillId();

  // Ensure selectedSupplierFilterId still exists
  if (selectedSupplierFilterId && !allSuppliers.some((s) => s.id === selectedSupplierFilterId)) {
    selectedSupplierFilterId = null;
  }
  if (preselectedBillSupplierId && !allSuppliers.some((s) => s.id === preselectedBillSupplierId)) {
    preselectedBillSupplierId = null;
  }

  const sq = supplierSearch.trim().toLowerCase();
  const filteredSuppliers = allSuppliers.filter((s) => {
    if (supplierFilter === 'due' && s.total_remaining <= 0) return false;
    if (supplierFilter === 'settled' && s.total_remaining > 0) return false;
    if (sq) {
      const linkedClient = s.linked_client_id ? clients.find((c) => c.id === s.linked_client_id) : null;
      const matches =
        s.id.toLowerCase().includes(sq) ||
        s.name.toLowerCase().includes(sq) ||
        s.phone.toLowerCase().includes(sq) ||
        s.notes.toLowerCase().includes(sq) ||
        (linkedClient && linkedClient.name.toLowerCase().includes(sq));
      if (!matches) return false;
    }
    return true;
  });

  const bq = billSearch.trim().toLowerCase();
  const filteredBills = allBills.filter((b) => {
    if (selectedSupplierFilterId && b.supplier_id !== selectedSupplierFilterId) return false;
    if (billFilter === 'due' && b.remaining_amount <= 0) return false;
    if (billFilter === 'settled' && b.remaining_amount > 0) return false;
    if (bq) {
      const matches =
        b.id.toLowerCase().includes(bq) ||
        b.supplier_id.toLowerCase().includes(bq) ||
        b.supplier_name.toLowerCase().includes(bq) ||
        b.bill_date.toLowerCase().includes(bq) ||
        b.notes.toLowerCase().includes(bq);
      if (!matches) return false;
    }
    return true;
  });

  const activeFilterSupplier = selectedSupplierFilterId
    ? allSuppliers.find((s) => s.id === selectedSupplierFilterId) || null
    : null;

  const settledSuppliersCount = allSuppliers.length - summary.dueSuppliersCount;
  const settledBillsCount = allBills.length - summary.dueBillsCount;

  container.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:14px; margin-bottom:14px;">
      <div class="kpi-card">
        <div class="kpi-label">إجمالي الموردين</div>
        <div class="kpi-value num">${summary.suppliersCount}</div>
        <div class="kpi-sub">لهم دفعات مستحقة: <strong class="num" style="color:${summary.dueSuppliersCount > 0 ? 'var(--danger)' : 'var(--success)'};">${summary.dueSuppliersCount}</strong></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">إجمالي فواتير الموردين (${summary.billsCount})</div>
        <div class="kpi-value num">${formatMoney(summary.totalAmount)}</div>
        <div class="kpi-sub">فواتير مستحقة: <strong class="num">${summary.dueBillsCount}</strong></div>
      </div>
      <div class="kpi-card" style="background:var(--success-soft); border-color:#a7f3d0;">
        <div class="kpi-label" style="color:var(--success);">إجمالي المدفوع للموردين</div>
        <div class="kpi-value num" style="color:var(--success);">${formatMoney(summary.totalPaid)}</div>
        <div class="kpi-sub">فواتير مسددة بالكامل: <strong class="num">${settledBillsCount}</strong></div>
      </div>
      <div class="kpi-card ${summary.totalRemaining > 0 ? 'debt-highlight' : ''}">
        <div class="kpi-label" style="color:${summary.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">المتبقي المستحق للموردين</div>
        <div class="kpi-value num" style="color:${summary.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(summary.totalRemaining)}</div>
        <div class="kpi-sub">${summary.totalRemaining > 0 ? 'يظهر للموظف في قائمة الدفعات المستحقة' : 'لا توجد دفعات مستحقة حالياً'}</div>
      </div>
    </div>

    <div class="grid-2" style="align-items:start; margin-bottom:14px;">
      <!-- Add Supplier Card -->
      <div class="card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <h2 class="card-title">🚚 إضافة مورد جديد</h2>
            <p class="card-subtitle">يمكنك اختيار عميل حالي لربطه كمورد (اختياري) أو إدخال اسم مورد جديد مباشرة</p>
          </div>
          <div class="seq-chip">المعرف القادم: <span class="code-id">${escapeHtml(nextSupplierId)}</span></div>
        </div>

        <div id="add-supplier-form">
          <div class="form-group">
            <label class="form-label" for="sup-link-client-filter">ربط بعميل حالي (اختياري — ليس شرطاً)</label>
            ${
              clients.length > 0
                ? `<input type="text" id="sup-link-client-filter" class="form-input" style="margin-bottom:6px; padding:7px 10px; font-size:14px;" placeholder="تصفية سريعة لقائمة العملاء بالاسم أو الرقم..." autocomplete="off" />`
                : ''
            }
            <select id="sup-link-client" class="form-select">
              <option value="">— مورد مستقل (إدخال اسم جديد بدون ربط بعميل) —</option>
              ${clients
                .map(
                  (c) =>
                    `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.id)})${c.phone ? ` — ${escapeHtml(c.phone)}` : ''}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="sup-name">اسم المورد *</label>
              <input type="text" id="sup-name" class="form-input" placeholder="مثال: شركة الأنوار للأكريليك" autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="sup-phone">رقم الهاتف (اختياري)</label>
              <input type="text" id="sup-phone" class="form-input num" placeholder="09xxxxxxxx" autocomplete="off" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="sup-notes">ملاحظات (اختياري)</label>
            <input type="text" id="sup-notes" class="form-input" placeholder="نوع المواد الموردة، مواعيد التوصيل..." autocomplete="off" />
          </div>

          <button type="button" id="sup-submit-btn" class="btn btn-primary" style="width:100%; padding:11px 18px;">
            ➕ حفظ المورد الجديد
          </button>
        </div>
      </div>

      <!-- Add Supplier Bill Card -->
      <div class="card" style="margin-bottom:0;">
        <div class="card-header">
          <div>
            <h2 class="card-title">🧾 تسجيل فاتورة / مشتريات مورد</h2>
            <p class="card-subtitle">تتلوّن الفاتورة بالأحمر الفاتح (<span class="code-id">#fde8e8</span>) إذا كان عليها متبقٍ وتظهر للموظف</p>
          </div>
          <div class="seq-chip">رقم الفاتورة: <span class="code-id">${escapeHtml(nextBillId)}</span></div>
        </div>

        <div id="add-supplier-bill-form">
          <div class="form-group">
            <label class="form-label" for="sb-supplier-select">اختر المورد أو أضف اسماً جديداً *</label>
            <select id="sb-supplier-select" class="form-select">
              <option value="__new__">+ إدخال اسم مورد جديد مباشرة...</option>
              ${
                allSuppliers.length > 0
                  ? `<optgroup label="الموردون المسجلون">
                      ${allSuppliers
                        .map(
                          (s) =>
                            `<option value="${escapeHtml(s.id)}" ${preselectedBillSupplierId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.id)})${s.total_remaining > 0 ? ` — مستحق ${formatMoney(s.total_remaining)}` : ''}</option>`
                        )
                        .join('')}
                    </optgroup>`
                  : ''
              }
              ${
                clients.length > 0
                  ? `<optgroup label="اختيار من العملاء الحاليين (اختياري)">
                      ${clients
                        .map(
                          (c) =>
                            `<option value="client:${escapeHtml(c.id)}">عميل: ${escapeHtml(c.name)} (${escapeHtml(c.id)})</option>`
                        )
                        .join('')}
                    </optgroup>`
                  : ''
              }
            </select>
          </div>

          <div id="sb-new-supplier-wrap" class="form-group" style="${preselectedBillSupplierId ? 'display:none;' : ''}">
            <label class="form-label" for="sb-new-supplier-name">اسم المورد الجديد *</label>
            <input type="text" id="sb-new-supplier-name" class="form-input" placeholder="اكتب اسم المورد ليتم تسجيله تلقائياً مع الفاتورة" autocomplete="off" />
          </div>

          <div class="grid-3">
            <div class="form-group">
              <label class="form-label" for="sb-date">تاريخ الفاتورة</label>
              <input type="date" id="sb-date" class="form-input num" value="${todayISO()}" />
            </div>
            <div class="form-group">
              <label class="form-label" for="sb-total">إجمالي الفاتورة *</label>
              <input type="text" inputmode="decimal" id="sb-total" class="form-input num" placeholder="مثال: 1200" autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="sb-paid">
                <span>المدفوع</span>
                <button type="button" id="sb-pay-full-btn" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:12px;">كامل</button>
              </label>
              <input type="text" inputmode="decimal" id="sb-paid" class="form-input num" placeholder="0 = آجل" autocomplete="off" />
            </div>
          </div>

          <div class="preview-box" style="margin-top:0; margin-bottom:12px; padding:10px 12px;">
            <div class="preview-item" id="sb-rem-preview-box">
              <div class="preview-label">المتبقي المستحق للمورد</div>
              <div class="preview-value num" id="sb-rem-preview-val">0</div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="sb-notes">ملاحظات / تفاصيل المشتريات (اختياري)</label>
            <input type="text" id="sb-notes" class="form-input" placeholder="مثال: 10 ألواح MDF + 5 ألواح بلكسي أسود" autocomplete="off" />
          </div>

          <button type="button" id="sb-submit-btn" class="btn btn-success" style="width:100%; padding:11px 18px;">
            💾 تسجيل فاتورة المورد
          </button>
        </div>
      </div>
    </div>

    <!-- Suppliers Directory Table -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">📋 قائمة الموردين (${allSuppliers.length})</h3>
          <p class="card-subtitle">يتلوّن صف المورد بالأحمر الفاتح (<span class="code-id">#fde8e8</span>) عند وجود دفعات مستحقة له ويعود للأبيض فور السداد الكامل</p>
        </div>
      </div>

      <div class="filter-bar">
        <input type="text" id="sup-search" class="form-input" style="max-width:300px;" placeholder="بحث بالاسم أو الرقم أو الهاتف..." value="${escapeHtml(supplierSearch)}" />
        <button type="button" class="filter-pill ${supplierFilter === 'all' ? 'active' : ''}" data-sfilter="all">الكل (${allSuppliers.length})</button>
        <button type="button" class="filter-pill ${supplierFilter === 'due' ? 'active' : ''}" data-sfilter="due">لهم دفعات مستحقة (${summary.dueSuppliersCount})</button>
        <button type="button" class="filter-pill ${supplierFilter === 'settled' ? 'active' : ''}" data-sfilter="settled">مسدد بالكامل (${settledSuppliersCount})</button>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>المعرف</th>
              <th>اسم المورد</th>
              <th>الهاتف</th>
              <th>عميل مرتبط</th>
              <th>عدد الفواتير</th>
              <th>إجمالي المشتريات</th>
              <th>المدفوع</th>
              <th>المتبقي المستحق</th>
              <th>ملاحظات</th>
              <th>الإجراءات</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredSuppliers.length === 0
                ? '<tr><td colspan="10" style="text-align:center; padding:24px; color:var(--text-muted);">لا يوجد موردون مطابقون حالياً.</td></tr>'
                : filteredSuppliers
                    .map((s) => {
                      const linkedClient = s.linked_client_id
                        ? clients.find((c) => c.id === s.linked_client_id)
                        : null;
                      return `
                        <tr class="${s.total_remaining > 0 ? 'debt-highlight' : ''}">
                          <td><span class="code-id">${escapeHtml(s.id)}</span></td>
                          <td><strong>${escapeHtml(s.name)}</strong></td>
                          <td class="num">${s.phone ? escapeHtml(s.phone) : '—'}</td>
                          <td>
                            ${
                              linkedClient
                                ? `<button type="button" class="btn btn-secondary btn-sm" data-open-linked-client="${escapeHtml(linkedClient.id)}" title="فتح ملف العميل">👤 ${escapeHtml(linkedClient.name)} (<span class="code-id">${escapeHtml(linkedClient.id)}</span>)</button>`
                                : '<span style="color:var(--text-muted); font-size:13.5px;">مستقل</span>'
                            }
                          </td>
                          <td class="num">${s.bills_count}</td>
                          <td class="num" style="font-weight:700;">${formatMoney(s.total_amount)}</td>
                          <td class="num" style="color:var(--success);">${formatMoney(s.total_paid)}</td>
                          <td class="num" style="font-weight:800; color:${s.total_remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(s.total_remaining)}</td>
                          <td style="max-width:180px; color:var(--text-secondary);">${s.notes ? escapeHtml(s.notes) : '—'}</td>
                          <td>
                            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                              <button type="button" class="btn btn-primary btn-sm" data-quick-bill-sup="${escapeHtml(s.id)}">+ فاتورة</button>
                              <button type="button" class="btn btn-secondary btn-sm" data-filter-bills-sup="${escapeHtml(s.id)}">الفواتير</button>
                              <button type="button" class="btn btn-secondary btn-sm" data-edit-sup="${escapeHtml(s.id)}">تعديل</button>
                              <button type="button" class="btn btn-danger btn-sm" data-delete-sup="${escapeHtml(s.id)}">حذف</button>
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
    </div>

    <!-- Supplier Bills Table -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">📑 سجل فواتير ومشتريات الموردين (${allBills.length})</h3>
          <p class="card-subtitle">سجّل دفعات جزئية أو كاملة لأي فاتورة مستحقة — يعود اللون للأبيض تلقائياً عند بلوغ المتبقي صفراً</p>
        </div>
        <button type="button" id="export-supplier-bills-csv" class="btn btn-success btn-sm">📥 تصدير CSV</button>
      </div>

      <div class="filter-bar">
        <input type="text" id="sb-search" class="form-input" style="max-width:300px;" placeholder="بحث برقم الفاتورة أو المورد أو الملاحظة..." value="${escapeHtml(billSearch)}" />
        <button type="button" class="filter-pill ${billFilter === 'all' ? 'active' : ''}" data-bfilter="all">الكل (${allBills.length})</button>
        <button type="button" class="filter-pill ${billFilter === 'due' ? 'active' : ''}" data-bfilter="due">مستحقة / غير مسددة (${summary.dueBillsCount})</button>
        <button type="button" class="filter-pill ${billFilter === 'settled' ? 'active' : ''}" data-bfilter="settled">مسددة (${settledBillsCount})</button>
        ${
          activeFilterSupplier
            ? `<button type="button" class="btn btn-warning btn-sm" id="clear-sup-bill-filter">✕ المورد: ${escapeHtml(activeFilterSupplier.name)} (عرض الكل)</button>`
            : ''
        }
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
              filteredBills.length === 0
                ? '<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد فواتير موردين مطابقة حالياً.</td></tr>'
                : filteredBills
                    .map((b) => {
                      const st = billStatusBadge(b.total_amount, b.paid_amount, b.remaining_amount);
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
                          <td><span class="badge ${st.cls}">${st.label}</span></td>
                          <td style="max-width:200px; color:var(--text-secondary);">${b.notes ? escapeHtml(b.notes) : '—'}</td>
                          <td>
                            <div style="display:flex; gap:6px; flex-wrap:wrap;">
                              ${
                                b.remaining_amount > 0
                                  ? `<button type="button" class="btn btn-danger btn-sm" data-pay-sb="${escapeHtml(b.id)}">تسجيل دفعة</button>`
                                  : ''
                              }
                              <button type="button" class="btn btn-secondary btn-sm" data-edit-sb="${escapeHtml(b.id)}">تعديل</button>
                              <button type="button" class="btn btn-danger btn-sm" data-delete-sb="${escapeHtml(b.id)}">حذف</button>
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
    </div>
  `;

  // Wire Add Supplier form
  const clientFilterInput = container.querySelector('#sup-link-client-filter') as HTMLInputElement | null;
  const linkClientSelect = container.querySelector('#sup-link-client') as HTMLSelectElement;
  const supNameInput = container.querySelector('#sup-name') as HTMLInputElement;
  const supPhoneInput = container.querySelector('#sup-phone') as HTMLInputElement;
  const supNotesInput = container.querySelector('#sup-notes') as HTMLInputElement;

  if (clientFilterInput && linkClientSelect) {
    clientFilterInput.addEventListener('input', () => {
      const q = clientFilterInput.value.trim().toLowerCase();
      const prevVal = linkClientSelect.value;
      const matches = clients.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
      );
      linkClientSelect.innerHTML = `
        <option value="">— مورد مستقل (إدخال اسم جديد بدون ربط بعميل) —</option>
        ${matches
          .map(
            (c) =>
              `<option value="${escapeHtml(c.id)}" ${prevVal === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)})${c.phone ? ` — ${escapeHtml(c.phone)}` : ''}</option>`
          )
          .join('')}
      `;
    });
  }

  linkClientSelect?.addEventListener('change', () => {
    const cid = linkClientSelect.value;
    if (!cid) return;
    const found = clients.find((c) => c.id === cid);
    if (found) {
      supNameInput.value = found.name;
      if (found.phone) supPhoneInput.value = found.phone;
    }
  });

  const handleAddSupplier = () => {
    const res = store.createSupplier({
      name: supNameInput.value,
      phone: supPhoneInput.value,
      linked_client_id: linkClientSelect.value || null,
      notes: supNotesInput.value,
    });
    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر إضافة المورد', 'danger');
      supNameInput.focus();
      return;
    }
    soundEngine.save();
    preselectedBillSupplierId = res.supplier?.id || null;
    showToast(`تم تسجيل المورد ${res.supplier?.name} (${res.supplier?.id}) بنجاح`, 'success');
  };

  container.querySelector('#sup-submit-btn')?.addEventListener('click', handleAddSupplier);
  [supNameInput, supPhoneInput, supNotesInput].forEach((inp) => {
    inp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddSupplier();
      }
    });
  });

  // Wire Add Supplier Bill form
  const sbSelect = container.querySelector('#sb-supplier-select') as HTMLSelectElement;
  const sbNewWrap = container.querySelector('#sb-new-supplier-wrap') as HTMLElement;
  const sbNewNameInput = container.querySelector('#sb-new-supplier-name') as HTMLInputElement;
  const sbDateInput = container.querySelector('#sb-date') as HTMLInputElement;
  const sbTotalInput = container.querySelector('#sb-total') as HTMLInputElement;
  const sbPaidInput = container.querySelector('#sb-paid') as HTMLInputElement;
  const sbNotesInput = container.querySelector('#sb-notes') as HTMLInputElement;
  const sbRemBox = container.querySelector('#sb-rem-preview-box') as HTMLElement;
  const sbRemVal = container.querySelector('#sb-rem-preview-val') as HTMLElement;

  const updateBillSupplierMode = () => {
    const val = sbSelect.value;
    sbNewWrap.style.display = val === '__new__' ? '' : 'none';
  };
  updateBillSupplierMode();
  sbSelect?.addEventListener('change', () => {
    updateBillSupplierMode();
    if (sbSelect.value === '__new__') {
      sbNewNameInput.focus();
    }
  });

  const updateBillRemainingPreview = () => {
    const total = parseNumberInput(sbTotalInput.value);
    const paidRaw = sbPaidInput.value.trim();
    const paid = paidRaw === '' ? 0 : parseNumberInput(paidRaw);
    const safeTotal = Number.isFinite(total) && total > 0 ? total : 0;
    const safePaid = Number.isFinite(paid) && paid >= 0 ? Math.min(safeTotal, paid) : 0;
    const rem = Math.max(0, Number((safeTotal - safePaid).toFixed(2)));
    sbRemVal.textContent = formatMoney(rem);
    sbRemVal.style.color = rem > 0 ? 'var(--danger)' : 'var(--success)';
    sbRemBox.classList.toggle('debt-highlight', rem > 0);
  };
  updateBillRemainingPreview();
  sbTotalInput?.addEventListener('input', updateBillRemainingPreview);
  sbPaidInput?.addEventListener('input', updateBillRemainingPreview);

  container.querySelector('#sb-pay-full-btn')?.addEventListener('click', () => {
    soundEngine.click();
    const total = parseNumberInput(sbTotalInput.value);
    if (Number.isFinite(total) && total > 0) {
      sbPaidInput.value = String(total);
      updateBillRemainingPreview();
    }
  });

  const handleAddBill = () => {
    const selectedVal = sbSelect.value;
    const total = parseNumberInput(sbTotalInput.value);
    const paidRaw = sbPaidInput.value.trim();
    const paid = paidRaw === '' ? 0 : parseNumberInput(paidRaw);

    if (!Number.isFinite(total) || total <= 0) {
      soundEngine.warning();
      showToast('يرجى إدخال قيمة الفاتورة الإجمالية أكبر من صفر', 'danger');
      sbTotalInput.focus();
      return;
    }

    let supplier_id: string | undefined;
    let new_supplier_name: string | undefined;
    let linked_client_id: string | null = null;

    if (selectedVal === '__new__') {
      new_supplier_name = sbNewNameInput.value.trim();
      if (!new_supplier_name) {
        soundEngine.warning();
        showToast('يرجى إدخال اسم المورد الجديد أو اختيار مورد حالي', 'danger');
        sbNewNameInput.focus();
        return;
      }
    } else if (selectedVal.startsWith('client:')) {
      linked_client_id = selectedVal.slice('client:'.length);
    } else {
      supplier_id = selectedVal;
    }

    const res = store.createSupplierBill({
      supplier_id,
      new_supplier_name,
      linked_client_id,
      bill_date: sbDateInput.value || todayISO(),
      total_amount: total,
      paid_amount: paid,
      notes: sbNotesInput.value,
      created_by: 'المدير',
    });

    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر تسجيل فاتورة المورد', 'danger');
      return;
    }

    preselectedBillSupplierId = res.supplier?.id || null;
    soundEngine.save();
    showToast(
      `تم تسجيل فاتورة المورد ${res.bill?.id} (${res.bill?.supplier_name}) بنجاح`,
      res.bill && res.bill.remaining_amount > 0 ? 'warning' : 'success'
    );
  };

  container.querySelector('#sb-submit-btn')?.addEventListener('click', handleAddBill);
  [sbNewNameInput, sbTotalInput, sbPaidInput, sbNotesInput].forEach((inp) => {
    inp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAddBill();
      }
    });
  });

  // Wire Suppliers search & filters
  const supSearchEl = container.querySelector('#sup-search') as HTMLInputElement;
  supSearchEl?.addEventListener('input', () => {
    supplierSearch = supSearchEl.value;
    renderAdminSuppliersView(container, options);
    const next = container.querySelector('#sup-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-sfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      supplierFilter = (btn as HTMLElement).dataset.sfilter as typeof supplierFilter;
      renderAdminSuppliersView(container, options);
    });
  });

  container.querySelectorAll('[data-open-linked-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cid = (btn as HTMLElement).dataset.openLinkedClient;
      if (cid) {
        soundEngine.click();
        options?.onOpenClientProfile?.(cid);
      }
    });
  });

  container.querySelectorAll('[data-quick-bill-sup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      preselectedBillSupplierId = (btn as HTMLElement).dataset.quickBillSup || null;
      renderAdminSuppliersView(container, options);
      const totalEl = container.querySelector('#sb-total') as HTMLInputElement | null;
      totalEl?.focus();
    });
  });

  container.querySelectorAll('[data-filter-bills-sup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      selectedSupplierFilterId = (btn as HTMLElement).dataset.filterBillsSup || null;
      renderAdminSuppliersView(container, options);
    });
  });

  container.querySelectorAll('[data-edit-sup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const supId = (btn as HTMLElement).dataset.editSup;
      const sup = (store.getSnapshot().suppliers || []).find((s) => s.id === supId);
      if (sup) openEditSupplierModal(sup);
    });
  });

  container.querySelectorAll('[data-delete-sup]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const supId = (btn as HTMLElement).dataset.deleteSup;
      const sup = (store.getSnapshot().suppliers || []).find((s) => s.id === supId);
      if (!sup) return;
      openConfirmModal({
        title: 'تأكيد حذف المورد',
        message: `هل أنت متأكد من حذف المورد ${sup.name} (${sup.id})؟`,
        detail: 'سيتم حذف المورد وجميع فواتيره المرتبطة به نهائياً من النظام.',
        confirmLabel: 'حذف المورد',
        onConfirm: () => {
          const res = store.deleteSupplier(sup.id);
          if (!res.ok) {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف المورد', 'danger');
            return;
          }
          soundEngine.warning();
          showToast(
            `تم حذف المورد ${sup.name} (${res.deletedBillsCount} فاتورة مرتبطة)`,
            'warning'
          );
        },
      });
    });
  });

  // Wire Bills search, filters, actions
  const sbSearchEl = container.querySelector('#sb-search') as HTMLInputElement;
  sbSearchEl?.addEventListener('input', () => {
    billSearch = sbSearchEl.value;
    renderAdminSuppliersView(container, options);
    const next = container.querySelector('#sb-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-bfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      billFilter = (btn as HTMLElement).dataset.bfilter as typeof billFilter;
      renderAdminSuppliersView(container, options);
    });
  });

  container.querySelector('#clear-sup-bill-filter')?.addEventListener('click', () => {
    soundEngine.click();
    selectedSupplierFilterId = null;
    renderAdminSuppliersView(container, options);
  });

  container.querySelector('#export-supplier-bills-csv')?.addEventListener('click', () => {
    soundEngine.save();
    downloadCSV(
      'laser_crm_supplier_bills.csv',
      ['رقم الفاتورة', 'التاريخ', 'معرف المورد', 'اسم المورد', 'الإجمالي', 'المدفوع', 'المتبقي', 'ملاحظات'],
      filteredBills.map((b) => [
        b.id,
        b.bill_date,
        b.supplier_id,
        b.supplier_name,
        b.total_amount,
        b.paid_amount,
        b.remaining_amount,
        b.notes,
      ])
    );
    showToast('تم تصدير سجل فواتير الموردين بصيغة CSV بنجاح', 'success');
  });

  container.querySelectorAll('[data-pay-sb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const billId = (btn as HTMLElement).dataset.paySb;
      const bill = (store.getSnapshot().supplier_bills || []).find((b) => b.id === billId);
      if (bill) openSupplierPaymentModal(bill, 'المدير');
    });
  });

  container.querySelectorAll('[data-edit-sb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const billId = (btn as HTMLElement).dataset.editSb;
      const bill = (store.getSnapshot().supplier_bills || []).find((b) => b.id === billId);
      if (bill) openEditSupplierBillModal(bill);
    });
  });

  container.querySelectorAll('[data-delete-sb]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const billId = (btn as HTMLElement).dataset.deleteSb;
      const bill = (store.getSnapshot().supplier_bills || []).find((b) => b.id === billId);
      if (!bill) return;
      openConfirmModal({
        title: 'تأكيد حذف فاتورة المورد',
        message: `هل أنت متأكد من حذف الفاتورة ${bill.id} للمورد ${bill.supplier_name} بقيمة ${formatMoney(bill.total_amount)}؟`,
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

export function renderEmployeeSuppliersDueView(container: HTMLElement): void {
  const dueSuppliers = store.getSuppliersWithDuePayments();
  const dueBills = store.getDueSupplierBills();
  const totalDue = dueBills.reduce((acc, b) => acc + b.remaining_amount, 0);

  if (dueBills.length === 0) {
    container.innerHTML = `
      <div class="card" style="text-align:center; padding:42px 24px;">
        <div style="font-size:44px; margin-bottom:10px;">✅</div>
        <h2 class="card-title" style="justify-content:center; margin-bottom:8px;">لا توجد دفعات مستحقة للموردين حالياً</h2>
        <p class="card-subtitle" style="max-width:460px; margin:0 auto;">
          تظهر هذه القائمة تلقائياً للموظف فقط عندما يكون هناك دفعات متبقية مستحقة لأحد الموردين. جميع حسابات الموردين مسددة حالياً.
        </p>
      </div>
    `;
    return;
  }

  const suppliersMap = new Map(dueSuppliers.map((s) => [s.id, s]));

  container.innerHTML = `
    <div class="grid-3" style="margin-bottom:14px;">
      <div class="kpi-card debt-highlight">
        <div class="kpi-label" style="color:var(--danger);">موردون لهم دفعات مستحقة</div>
        <div class="kpi-value num" style="color:var(--danger);">${dueSuppliers.length}</div>
        <div class="kpi-sub">يُعرض فقط الموردون ذوو الأرصدة المستحقة</div>
      </div>
      <div class="kpi-card debt-highlight">
        <div class="kpi-label" style="color:var(--danger);">عدد الفواتير المستحقة</div>
        <div class="kpi-value num" style="color:var(--danger);">${dueBills.length}</div>
        <div class="kpi-sub">تختفي تلقائياً فور سدادها من الإدارة</div>
      </div>
      <div class="kpi-card debt-highlight">
        <div class="kpi-label" style="color:var(--danger);">إجمالي الدفعات المستحقة</div>
        <div class="kpi-value num" style="color:var(--danger);">${formatMoney(totalDue)}</div>
        <div class="kpi-sub">مجموع المبالغ المتبقية للموردين</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🚚 الموردون الذين لهم دفعات مستحقة (${dueSuppliers.length})</h2>
          <p class="card-subtitle">ملخص المبالغ المتبقية لكل مورد</p>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>المعرف</th>
              <th>اسم المورد</th>
              <th>الهاتف</th>
              <th>فواتير مستحقة</th>
              <th>إجمالي المستحق</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            ${dueSuppliers
              .map(
                (s) => `
              <tr class="debt-highlight">
                <td><span class="code-id">${escapeHtml(s.id)}</span></td>
                <td><strong>${escapeHtml(s.name)}</strong></td>
                <td class="num">${s.phone ? escapeHtml(s.phone) : '—'}</td>
                <td class="num">${s.due_bills_count}</td>
                <td class="num" style="font-weight:800; color:var(--danger);">${formatMoney(s.total_remaining)}</td>
                <td style="color:var(--text-secondary);">${s.notes ? escapeHtml(s.notes) : '—'}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">🧾 تفاصيل الفواتير المستحقة للموردين (${dueBills.length})</h3>
          <p class="card-subtitle">تُعرض فقط الفواتير غير المسددة أو المدفوعة جزئياً</p>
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
              <th>المتبقي المستحق</th>
              <th>الحالة</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            ${dueBills
              .map((b) => {
                const st = billStatusBadge(b.total_amount, b.paid_amount, b.remaining_amount);
                const sup = suppliersMap.get(b.supplier_id);
                return `
                  <tr class="debt-highlight">
                    <td><span class="code-id">${escapeHtml(b.id)}</span></td>
                    <td class="num">${escapeHtml(b.bill_date)}</td>
                    <td>
                      <strong>${escapeHtml(b.supplier_name)}</strong>
                      ${sup?.phone ? `<div class="num" style="font-size:12.5px; color:var(--text-muted);">${escapeHtml(sup.phone)}</div>` : ''}
                    </td>
                    <td class="num" style="font-weight:700;">${formatMoney(b.total_amount)}</td>
                    <td class="num" style="color:var(--success);">${formatMoney(b.paid_amount)}</td>
                    <td class="num" style="font-weight:800; color:var(--danger);">${formatMoney(b.remaining_amount)}</td>
                    <td><span class="badge ${st.cls}">${st.label}</span></td>
                    <td style="max-width:220px; color:var(--text-secondary);">${b.notes ? escapeHtml(b.notes) : '—'}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}
