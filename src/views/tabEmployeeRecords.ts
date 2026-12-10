import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, formatMoney } from '../utils';
import { printEmployeeSalesReport } from '../print';
import { openLightbox, showToast } from './modals';

let empSubView: 'orders' | 'clients' = 'orders';
let empOrderFilter: 'all' | 'debt' | 'paid' = 'all';
let empClientFilter: 'all' | 'debt' | 'مفرق' | 'جملة' | 'VIP' = 'all';
let empSearchQuery = '';

export function renderEmployeeRecordsView(container: HTMLElement): void {
  const summary = store.getFinancialSummary();
  const clientsAll = store.getClientsWithStats();
  const ordersAll = store.getSnapshot().orders;
  const q = empSearchQuery.trim().toLowerCase();

  const filteredClients = clientsAll.filter((c) => {
    if (empClientFilter === 'debt' && c.total_remaining <= 0) return false;
    if ((empClientFilter === 'مفرق' || empClientFilter === 'جملة' || empClientFilter === 'VIP') && c.tier !== empClientFilter) {
      return false;
    }
    if (q && !c.name.toLowerCase().includes(q) && !c.id.toLowerCase().includes(q) && !c.phone.toLowerCase().includes(q)) {
      return false;
    }
    return true;
  });

  const filteredOrders = ordersAll.filter((o) => {
    if (empOrderFilter === 'debt' && o.remaining <= 0) return false;
    if (empOrderFilter === 'paid' && o.remaining > 0) return false;
    if (
      q &&
      !o.id.toLowerCase().includes(q) &&
      !o.client_name.toLowerCase().includes(q) &&
      !o.invoice_id.toLowerCase().includes(q) &&
      !o.created_by.toLowerCase().includes(q) &&
      !o.notes.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="grid-3" style="margin-bottom:14px;">
      <div class="kpi-card" style="background:var(--primary-soft); border-color:#bfdbfe;">
        <div class="kpi-label" style="color:var(--primary);">إجمالي المبيعات</div>
        <div class="kpi-value num" style="color:var(--primary);">${formatMoney(summary.totalSales)}</div>
        <div class="kpi-sub">إجمالي الطلبات المسجلة: <span class="num">${ordersAll.length}</span></div>
      </div>
      <div class="kpi-card" style="background:var(--success-soft); border-color:#a7f3d0;">
        <div class="kpi-label" style="color:var(--success);">الموجود في الخزينة</div>
        <div class="kpi-value num" style="color:${summary.cashbox >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(summary.cashbox)}</div>
        <div class="kpi-sub">الرصيد النقدي المتاح حالياً في الصندوق</div>
      </div>
      <div class="kpi-card ${summary.totalRemaining > 0 ? 'debt-highlight' : ''}">
        <div class="kpi-label" style="color:${summary.totalRemaining > 0 ? 'var(--danger)' : 'var(--text-muted)'};">المتبقي على العملاء</div>
        <div class="kpi-value num" style="color:${summary.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(summary.totalRemaining)}</div>
        <div class="kpi-sub">إجمالي الذمم غير المسددة على العملاء</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">📋 سجل العملاء والطلبات الكامل (متزامن)</h2>
          <p class="card-subtitle">يعرض جميع العملاء والطلبات المضافة من الموظفين والإدارة لحظياً</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <button type="button" id="emp-sub-orders-btn" class="btn ${empSubView === 'orders' ? 'btn-primary' : 'btn-secondary'}">جدول الطلبات (${ordersAll.length})</button>
          <button type="button" id="emp-sub-clients-btn" class="btn ${empSubView === 'clients' ? 'btn-primary' : 'btn-secondary'}">جدول العملاء (${clientsAll.length})</button>
          <button type="button" id="emp-rec-print-btn" class="btn btn-secondary btn-sm">🖨️ طباعة</button>
          <button type="button" id="emp-rec-pdf-btn" class="btn btn-primary btn-sm">📄 تصدير PDF</button>
        </div>
      </div>

      <div class="filter-bar">
        <input type="text" id="emp-records-search" class="form-input" style="max-width:340px;" placeholder="بحث بالاسم أو رقم الطلب أو الفاتورة..." value="${escapeHtml(empSearchQuery)}" />
        ${
          empSubView === 'orders'
            ? `
          <button type="button" class="filter-pill ${empOrderFilter === 'all' ? 'active' : ''}" data-emp-ofilter="all">كل الطلبات (${ordersAll.length})</button>
          <button type="button" class="filter-pill ${empOrderFilter === 'debt' ? 'active' : ''}" data-emp-ofilter="debt">عليها متبقي (${ordersAll.filter((o) => o.remaining > 0).length})</button>
          <button type="button" class="filter-pill ${empOrderFilter === 'paid' ? 'active' : ''}" data-emp-ofilter="paid">مسددة بالكامل (${ordersAll.filter((o) => o.remaining === 0).length})</button>
        `
            : `
          <button type="button" class="filter-pill ${empClientFilter === 'all' ? 'active' : ''}" data-emp-cfilter="all">الكل (${clientsAll.length})</button>
          <button type="button" class="filter-pill ${empClientFilter === 'debt' ? 'active' : ''}" data-emp-cfilter="debt">عليهم متبقي فقط (${clientsAll.filter((c) => c.total_remaining > 0).length})</button>
          <button type="button" class="filter-pill ${empClientFilter === 'جملة' ? 'active' : ''}" data-emp-cfilter="جملة">جملة</button>
          <button type="button" class="filter-pill ${empClientFilter === 'مفرق' ? 'active' : ''}" data-emp-cfilter="مفرق">مفرق</button>
          <button type="button" class="filter-pill ${empClientFilter === 'VIP' ? 'active' : ''}" data-emp-cfilter="VIP">VIP</button>
        `
        }
      </div>

      ${
        empSubView === 'orders'
          ? `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>رقم الطلب</th>
                <th>التاريخ</th>
                <th>العميل</th>
                <th>الفاتورة</th>
                <th>المبيع كامل</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>المدخل</th>
                <th>ملاحظات</th>
                <th>الصورة</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredOrders.length === 0
                  ? '<tr><td colspan="10" style="text-align:center; color:var(--text-muted); padding:24px;">لا توجد طلبات مسجلة مطابقة للبحث</td></tr>'
                  : filteredOrders
                      .map(
                        (o) => `
                  <tr class="${o.remaining > 0 ? 'debt-highlight' : ''}">
                    <td><span class="code-id">${escapeHtml(o.id)}</span></td>
                    <td class="num">${escapeHtml(o.order_date)}</td>
                    <td><strong>${escapeHtml(o.client_name)}</strong></td>
                    <td><span class="code-id">${escapeHtml(o.invoice_id)}</span></td>
                    <td class="num" style="font-weight:700;">${formatMoney(o.total_sale)}</td>
                    <td class="num" style="color:var(--success);">${formatMoney(o.paid)}</td>
                    <td class="num" style="font-weight:800; color:${o.remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(o.remaining)}</td>
                    <td><span class="badge ${o.created_by_id === 'EMP-01' ? 'badge-blue' : 'badge-gray'}">${escapeHtml(o.created_by)}</span></td>
                    <td>${escapeHtml(o.notes || '—')}</td>
                    <td>
                      ${
                        o.photo_path
                          ? `<img src="${escapeHtml(o.photo_path)}" alt="صورة" style="width:44px; height:34px; object-fit:cover; border-radius:6px; cursor:pointer; border:1px solid var(--border-strong);" data-zoom-src="${escapeHtml(o.photo_path)}" data-zoom-cap="${escapeHtml(o.id + ' — ' + o.client_name)}" />`
                          : '—'
                      }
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
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>المعرف</th>
                <th>اسم العميل</th>
                <th>الهاتف</th>
                <th>الفئة</th>
                <th>الطلبات</th>
                <th>المبيعات</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>آخر طلب</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredClients.length === 0
                  ? '<tr><td colspan="9" style="text-align:center; color:var(--text-muted); padding:24px;">لا يوجد عملاء مطابقون للبحث</td></tr>'
                  : filteredClients
                      .map(
                        (c) => `
                  <tr class="${c.total_remaining > 0 ? 'debt-highlight' : ''}">
                    <td><span class="code-id">${escapeHtml(c.id)}</span></td>
                    <td>
                      <strong>${escapeHtml(c.name)}</strong>
                      ${c.followup_priority === 'عالية' ? '<span class="badge badge-red" style="margin-right:6px;">أولوية عالية</span>' : ''}
                    </td>
                    <td class="num">${escapeHtml(c.phone || '—')}</td>
                    <td><span class="badge ${c.tier === 'VIP' ? 'badge-amber' : c.tier === 'جملة' ? 'badge-blue' : 'badge-gray'}">${escapeHtml(c.tier)}</span></td>
                    <td class="num">${c.orders_count}</td>
                    <td class="num" style="font-weight:700;">${formatMoney(c.total_sales)}</td>
                    <td class="num" style="color:var(--success);">${formatMoney(c.total_paid)}</td>
                    <td class="num" style="font-weight:800; color:${c.total_remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(c.total_remaining)}</td>
                    <td class="num">${escapeHtml(c.last_order_date || '—')}</td>
                  </tr>
                `
                      )
                      .join('')
              }
            </tbody>
          </table>
        </div>
      `
      }
    </div>
  `;

  container.querySelector('#emp-sub-orders-btn')?.addEventListener('click', () => {
    soundEngine.click();
    empSubView = 'orders';
    renderEmployeeRecordsView(container);
  });

  container.querySelector('#emp-sub-clients-btn')?.addEventListener('click', () => {
    soundEngine.click();
    empSubView = 'clients';
    renderEmployeeRecordsView(container);
  });

  const handleEmpRecordsPrint = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const res = await printEmployeeSalesReport({
      subView: empSubView,
      summary,
      orders: filteredOrders,
      clients: filteredClients,
      action,
    });
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(action === 'pdf' ? 'تم تصدير تقرير المبيعات والسجل بصيغة PDF' : 'تم إرسال التقرير للطباعة', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير التقرير', 'danger');
    }
  };
  container.querySelector('#emp-rec-print-btn')?.addEventListener('click', () => {
    void handleEmpRecordsPrint('print');
  });
  container.querySelector('#emp-rec-pdf-btn')?.addEventListener('click', () => {
    void handleEmpRecordsPrint('pdf');
  });

  const searchInput = container.querySelector('#emp-records-search') as HTMLInputElement;
  searchInput?.addEventListener('input', () => {
    empSearchQuery = searchInput.value;
    renderEmployeeRecordsView(container);
    const nextInput = container.querySelector('#emp-records-search') as HTMLInputElement | null;
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
    }
  });

  container.querySelectorAll('[data-emp-ofilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      empOrderFilter = (btn as HTMLElement).dataset.empOfilter as typeof empOrderFilter;
      renderEmployeeRecordsView(container);
    });
  });

  container.querySelectorAll('[data-emp-cfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      empClientFilter = (btn as HTMLElement).dataset.empCfilter as typeof empClientFilter;
      renderEmployeeRecordsView(container);
    });
  });

  container.querySelectorAll('[data-zoom-src]').forEach((el) => {
    el.addEventListener('click', () => {
      const h = el as HTMLElement;
      if (h.dataset.zoomSrc) openLightbox(h.dataset.zoomSrc, h.dataset.zoomCap || '');
    });
  });
}
