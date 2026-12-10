import { store } from '../store';
import { soundEngine } from '../audio';
import { downloadCSV, escapeHtml, formatMoney } from '../utils';
import { openConfirmModal, openEditOrderModal, openLightbox, openPaymentModal, showToast } from './modals';

export interface RecordsContext {
  onOpenClientProfile: (clientId: string) => void;
  onClientDeleted?: (clientId: string) => void;
  receivedBy: string;
}

let activeSubView: 'clients' | 'orders' = 'clients';
let clientFilter: 'all' | 'debt' | 'مفرق' | 'جملة' | 'VIP' = 'all';
let orderFilter: 'all' | 'debt' | 'paid' | 'pending-cost' = 'all';
let searchQuery = '';

export function renderRecordsView(container: HTMLElement, ctx: RecordsContext): void {
  const clientsAll = store.getClientsWithStats();
  const ordersAll = store.getSnapshot().orders;
  const pendingCostCount = ordersAll.filter((o) => Boolean(o.needsCost)).length;
  const q = searchQuery.trim().toLowerCase();

  const filteredClients = clientsAll.filter((c) => {
    if (clientFilter === 'debt' && c.total_remaining <= 0) return false;
    if ((clientFilter === 'مفرق' || clientFilter === 'جملة' || clientFilter === 'VIP') && c.tier !== clientFilter) return false;
    if (q && !c.name.toLowerCase().includes(q) && !c.id.toLowerCase().includes(q) && !c.phone.toLowerCase().includes(q)) return false;
    return true;
  });

  const filteredOrders = ordersAll.filter((o) => {
    if (orderFilter === 'debt' && o.remaining <= 0) return false;
    if (orderFilter === 'paid' && o.remaining > 0) return false;
    if (orderFilter === 'pending-cost' && !o.needsCost) return false;
    if (
      q &&
      !o.id.toLowerCase().includes(q) &&
      !o.client_name.toLowerCase().includes(q) &&
      !o.invoice_id.toLowerCase().includes(q) &&
      !o.created_by.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">📋 سجل العملاء وسجل الطلبات</h2>
          <p class="card-subtitle">تُلوّن الصفوف التي عليها مبلغ متبقي (<span class="code-id">remaining &gt; 0</span>) باللون الأحمر الفاتح تلقائياً</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button type="button" id="sub-clients-btn" class="btn ${activeSubView === 'clients' ? 'btn-primary' : 'btn-secondary'}">جدول العملاء (${clientsAll.length})</button>
          <button type="button" id="sub-orders-btn" class="btn ${activeSubView === 'orders' ? 'btn-primary' : 'btn-secondary'}">جدول الطلبات (${ordersAll.length})</button>
          <button type="button" id="export-csv-btn" class="btn btn-success">📥 تصدير CSV (Excel)</button>
        </div>
      </div>

      <div class="filter-bar">
        <input type="text" id="records-search" class="form-input" style="max-width:340px;" placeholder="بحث سريع في الجدول..." value="${escapeHtml(searchQuery)}" />
        ${
          activeSubView === 'clients'
            ? `
          <button type="button" class="filter-pill ${clientFilter === 'all' ? 'active' : ''}" data-cfilter="all">الكل (${clientsAll.length})</button>
          <button type="button" class="filter-pill ${clientFilter === 'debt' ? 'active' : ''}" data-cfilter="debt">عليهم متبقي فقط (${clientsAll.filter((c) => c.total_remaining > 0).length})</button>
          <button type="button" class="filter-pill ${clientFilter === 'جملة' ? 'active' : ''}" data-cfilter="جملة">جملة</button>
          <button type="button" class="filter-pill ${clientFilter === 'مفرق' ? 'active' : ''}" data-cfilter="مفرق">مفرق</button>
          <button type="button" class="filter-pill ${clientFilter === 'VIP' ? 'active' : ''}" data-cfilter="VIP">VIP</button>
        `
            : `
          <button type="button" class="filter-pill ${orderFilter === 'all' ? 'active' : ''}" data-ofilter="all">كل الطلبات (${ordersAll.length})</button>
          <button type="button" class="filter-pill ${orderFilter === 'pending-cost' ? 'active' : ''}" data-ofilter="pending-cost">⚠️ بانتظار التكلفة (${pendingCostCount})</button>
          <button type="button" class="filter-pill ${orderFilter === 'debt' ? 'active' : ''}" data-ofilter="debt">عليها متبقي (${ordersAll.filter((o) => o.remaining > 0).length})</button>
          <button type="button" class="filter-pill ${orderFilter === 'paid' ? 'active' : ''}" data-ofilter="paid">مسددة بالكامل (${ordersAll.filter((o) => o.remaining === 0).length})</button>
        `
        }
      </div>

      ${
        activeSubView === 'clients'
          ? `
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
                <th>الأرباح</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>آخر طلب</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredClients.length === 0
                  ? '<tr><td colspan="11" style="text-align:center; color:var(--text-muted); padding:24px;">لا توجد نتائج مطابقة للبحث</td></tr>'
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
                    <td class="num">${formatMoney(c.total_sales)}</td>
                    <td class="num" style="color:var(--success); font-weight:700;">${formatMoney(c.total_profit)}</td>
                    <td class="num">${formatMoney(c.total_paid)}</td>
                    <td class="num" style="font-weight:800; color:${c.total_remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(c.total_remaining)}</td>
                    <td class="num">${escapeHtml(c.last_order_date || '—')}</td>
                    <td>
                      <div style="display:flex; gap:6px; flex-wrap:nowrap;">
                        <button type="button" class="btn btn-secondary btn-sm" data-open-client="${escapeHtml(c.id)}">ملف العميل</button>
                        <button type="button" class="btn btn-danger btn-sm" data-delete-client="${escapeHtml(c.id)}">حذف</button>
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
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>رقم الطلب</th>
                <th>التاريخ</th>
                <th>العميل</th>
                <th>الفاتورة</th>
                <th>التكلفة</th>
                <th>المبيع</th>
                <th>المدفوع</th>
                <th>المتبقي</th>
                <th>الربح</th>
                <th>المدخل</th>
                <th>الصورة</th>
                <th>إجراء</th>
              </tr>
            </thead>
            <tbody>
              ${
                filteredOrders.length === 0
                  ? '<tr><td colspan="12" style="text-align:center; color:var(--text-muted); padding:24px;">لا توجد طلبات مطابقة</td></tr>'
                  : filteredOrders
                      .map(
                        (o) => `
                  <tr class="${o.remaining > 0 ? 'debt-highlight' : ''}">
                    <td><span class="code-id">${escapeHtml(o.id)}</span></td>
                    <td class="num">${escapeHtml(o.order_date)}</td>
                    <td>
                      <button type="button" class="btn btn-secondary btn-sm" style="border:none; background:transparent; padding:0; color:var(--primary); text-decoration:underline;" data-open-client="${escapeHtml(o.client_id)}">${escapeHtml(o.client_name)}</button>
                    </td>
                    <td><span class="code-id">${escapeHtml(o.invoice_id)}</span></td>
                    <td class="num">
                      ${
                        o.needsCost
                          ? `<span class="badge badge-amber">⚠️ بانتظار التكلفة</span>`
                          : formatMoney(o.cost)
                      }
                    </td>
                    <td class="num" style="font-weight:700;">${formatMoney(o.total_sale)}</td>
                    <td class="num" style="color:var(--success);">${formatMoney(o.paid)}</td>
                    <td class="num" style="font-weight:800; color:${o.remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(o.remaining)}</td>
                    <td class="num" style="color:var(--success);">${formatMoney(o.profit)}</td>
                    <td>${escapeHtml(o.created_by)}</td>
                    <td>
                      ${
                        o.photo_path
                          ? `<img src="${escapeHtml(o.photo_path)}" alt="صورة" style="width:44px; height:34px; object-fit:cover; border-radius:6px; cursor:pointer; border:1px solid var(--border-strong);" data-zoom-src="${escapeHtml(o.photo_path)}" data-zoom-cap="${escapeHtml(o.id + ' — ' + o.client_name)}" />`
                          : '—'
                      }
                    </td>
                    <td>
                      <div style="display:flex; gap:6px; align-items:center; flex-wrap:nowrap;">
                        ${
                          o.needsCost
                            ? `<button type="button" class="btn btn-warning btn-sm" data-edit-order="${escapeHtml(o.id)}">🧮 حساب التكلفة</button>`
                            : ''
                        }
                        ${
                          o.remaining > 0
                            ? `<button type="button" class="btn btn-success btn-sm" data-pay-order="${escapeHtml(o.id)}">سداد</button>`
                            : `<span class="badge badge-green">مسدد</span>`
                        }
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-order="${escapeHtml(o.id)}">تعديل</button>
                        <button type="button" class="btn btn-danger btn-sm" data-delete-order="${escapeHtml(o.id)}">حذف</button>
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
      }
    </div>
  `;

  container.querySelector('#sub-clients-btn')?.addEventListener('click', () => {
    soundEngine.click();
    activeSubView = 'clients';
    renderRecordsView(container, ctx);
  });

  container.querySelector('#sub-orders-btn')?.addEventListener('click', () => {
    soundEngine.click();
    activeSubView = 'orders';
    renderRecordsView(container, ctx);
  });

  const searchInput = container.querySelector('#records-search') as HTMLInputElement;
  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderRecordsView(container, ctx);
    const nextInput = container.querySelector('#records-search') as HTMLInputElement | null;
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
    }
  });

  container.querySelectorAll('[data-cfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      clientFilter = (btn as HTMLElement).dataset.cfilter as typeof clientFilter;
      renderRecordsView(container, ctx);
    });
  });

  container.querySelectorAll('[data-ofilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      orderFilter = (btn as HTMLElement).dataset.ofilter as typeof orderFilter;
      renderRecordsView(container, ctx);
    });
  });

  container.querySelector('#export-csv-btn')?.addEventListener('click', () => {
    soundEngine.save();
    if (activeSubView === 'clients') {
      downloadCSV(
        'laser_crm_clients.csv',
        ['المعرف', 'الاسم', 'الهاتف', 'الفئة', 'الأولوية', 'عدد الطلبات', 'المبيعات', 'التكلفة', 'الأرباح', 'المدفوع', 'المتبقي', 'آخر طلب'],
        filteredClients.map((c) => [
          c.id,
          c.name,
          c.phone,
          c.tier,
          c.followup_priority,
          c.orders_count,
          c.total_sales,
          c.total_cost,
          c.total_profit,
          c.total_paid,
          c.total_remaining,
          c.last_order_date || '',
        ])
      );
      showToast('تم تصدير جدول العملاء بصيغة CSV بنجاح', 'success');
    } else {
      downloadCSV(
        'laser_crm_orders.csv',
        ['رقم الطلب', 'التاريخ', 'العميل', 'الفاتورة', 'التكلفة', 'المبيع كامل', 'المدفوع', 'المتبقي', 'الربح', 'المدخل', 'ملاحظات'],
        filteredOrders.map((o) => [
          o.id,
          o.order_date,
          o.client_name,
          o.invoice_id,
          o.cost,
          o.total_sale,
          o.paid,
          o.remaining,
          o.profit,
          o.created_by,
          o.notes,
        ])
      );
      showToast('تم تصدير جدول الطلبات بصيغة CSV بنجاح', 'success');
    }
  });

  container.querySelectorAll('[data-open-client]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = (el as HTMLElement).dataset.openClient;
      if (id) {
        soundEngine.click();
        ctx.onOpenClientProfile(id);
      }
    });
  });

  container.querySelectorAll('[data-pay-order]').forEach((el) => {
    el.addEventListener('click', () => {
      const orderId = (el as HTMLElement).dataset.payOrder;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) openPaymentModal(ord, ctx.receivedBy);
    });
  });

  container.querySelectorAll('[data-edit-order]').forEach((el) => {
    el.addEventListener('click', () => {
      const orderId = (el as HTMLElement).dataset.editOrder;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) openEditOrderModal(ord);
    });
  });

  container.querySelectorAll('[data-delete-order]').forEach((el) => {
    el.addEventListener('click', () => {
      const orderId = (el as HTMLElement).dataset.deleteOrder;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (!ord) return;
      openConfirmModal({
        title: 'تأكيد حذف الطلب',
        message: `هل أنت متأكد من حذف الطلب ${ord.id} للعميل "${ord.client_name}"؟`,
        detail: `سيتم حذف الفاتورة المرتبطة (${ord.invoice_id}) وجميع دفعات هذا الطلب وتحديث رصيد العميل تلقائياً.`,
        confirmLabel: 'حذف الطلب نهائياً',
        onConfirm: () => {
          const res = store.deleteOrder(ord.id);
          if (!res.ok) {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف الطلب', 'danger');
            return;
          }
          soundEngine.warning();
          showToast(`تم حذف الطلب ${ord.id} وتحديث رصيد العميل`, 'warning');
        },
      });
    });
  });

  container.querySelectorAll('[data-delete-client]').forEach((el) => {
    el.addEventListener('click', () => {
      const clientId = (el as HTMLElement).dataset.deleteClient;
      const client = clientId ? store.getClientWithStatsById(clientId) : null;
      if (!client) return;
      openConfirmModal({
        title: 'تأكيد حذف العميل',
        message: `هل أنت متأكد من حذف العميل "${client.name}" (${client.id})؟`,
        detail:
          client.orders_count > 0
            ? `سيتم حذف ${client.orders_count} طلب وجميع الفواتير والدفعات المرتبطة بهذا العميل نهائياً ولا يمكن التراجع.`
            : 'سيتم حذف سجل العميل نهائياً من قاعدة البيانات.',
        confirmLabel: 'تأكيد الحذف النهائي',
        onConfirm: () => {
          const res = store.deleteClient(client.id);
          if (!res.ok) {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف العميل', 'danger');
            return;
          }
          soundEngine.warning();
          ctx.onClientDeleted?.(client.id);
          showToast(
            res.deletedOrdersCount > 0
              ? `تم حذف العميل ${client.name} مع ${res.deletedOrdersCount} طلب مرتبط به`
              : `تم حذف العميل ${client.name} بنجاح`,
            'warning'
          );
        },
      });
    });
  });

  container.querySelectorAll('[data-zoom-src]').forEach((el) => {
    el.addEventListener('click', () => {
      const h = el as HTMLElement;
      if (h.dataset.zoomSrc) openLightbox(h.dataset.zoomSrc, h.dataset.zoomCap || '');
    });
  });
}
