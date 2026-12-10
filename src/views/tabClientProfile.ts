import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, formatMoney } from '../utils';
import { openConfirmModal, openEditOrderModal, openLightbox, openPaymentModal, showToast } from './modals';

export interface ClientProfileContext {
  selectedClientId: string | null;
  onSelectClient: (clientId: string) => void;
  onNewOrderForClient: (clientId: string) => void;
  onClientDeleted?: (clientId: string) => void;
  receivedBy: string;
}

export function renderClientProfileView(container: HTMLElement, ctx: ClientProfileContext): void {
  const clients = store.getClientsWithStats();
  const activeId = ctx.selectedClientId && clients.some((c) => c.id === ctx.selectedClientId)
    ? ctx.selectedClientId
    : clients[0]?.id || null;

  const client = activeId ? clients.find((c) => c.id === activeId) || null : null;
  const orders = client
    ? store
        .getSnapshot()
        .orders.filter((o) => o.client_id === client.id)
        .sort((a, b) => (b.order_date > a.order_date ? 1 : -1))
    : [];

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🗂️ ملف العميل الشامل</h2>
          <p class="card-subtitle">عرض إحصائيات العميل وكافة طلباته مع الصور على اليسار وإمكانية التعديل والحذف والسداد المباشر</p>
        </div>
        ${
          client
            ? `<div style="display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" id="profile-new-order-btn" class="btn btn-primary">+ طلب جديد لهذا العميل</button>
                <button type="button" id="profile-delete-client-btn" class="btn btn-danger">🗑️ حذف العميل</button>
              </div>`
            : ''
        }
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">بحث فوري عن عميل</label>
          <input type="text" id="profile-client-search" class="form-input" placeholder="ابحث بالاسم أو المعرف أو الهاتف..." autocomplete="off" />
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">اختر العميل</label>
          <select id="profile-client-select" class="form-select">
            ${clients
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.id)}" ${c.id === activeId ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)})${c.total_remaining > 0 ? ` — متبقي: ${formatMoney(c.total_remaining)}` : ''}</option>`
              )
              .join('')}
          </select>
        </div>
      </div>

      ${
        !client
          ? `<div style="text-align:center; padding:30px; color:var(--text-muted);">لا يوجد عملاء مسجلون بعد.</div>`
          : `
        <div class="card ${client.total_remaining > 0 ? 'debt-highlight' : ''}" style="margin-bottom:20px; border-width:1.5px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px; margin-bottom:14px;">
            <div>
              <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <h3 style="margin:0; font-size:21px; font-weight:800;">${escapeHtml(client.name)}</h3>
                <span class="code-id badge badge-blue">${escapeHtml(client.id)}</span>
                <span class="badge ${client.tier === 'VIP' ? 'badge-amber' : client.tier === 'جملة' ? 'badge-blue' : 'badge-gray'}">${escapeHtml(client.tier)}</span>
                ${client.followup_priority === 'عالية' ? '<span class="badge badge-red">أولوية متابعة عالية</span>' : ''}
              </div>
              <div style="margin-top:6px; color:var(--text-secondary); font-size:15px;">
                الهاتف: <strong class="num">${escapeHtml(client.phone || 'غير مسجل')}</strong> |
                أضيف بواسطة: <strong>${escapeHtml(client.created_by)}</strong>
                ${client.notes ? ` | ملاحظات: ${escapeHtml(client.notes)}` : ''}
              </div>
            </div>
            <div style="text-align:left;">
              ${
                client.total_remaining > 0
                  ? `<span class="badge badge-red" style="font-size:15px; padding:6px 12px;">عليه متبقي: <span class="num">${formatMoney(client.total_remaining)}</span></span>`
                  : `<span class="badge badge-green" style="font-size:15px; padding:6px 12px;">✓ الحساب مسدد بالكامل</span>`
              }
            </div>
          </div>

          <div class="grid-4">
            <div class="kpi-card">
              <div class="kpi-label">عدد الطلبات</div>
              <div class="kpi-value num">${client.orders_count}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">إجمالي المبيعات</div>
              <div class="kpi-value num" style="color:var(--primary);">${formatMoney(client.total_sales)}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">التكلفة / صافي الأرباح</div>
              <div class="kpi-value num" style="font-size:19px;">
                <span style="color:var(--text-secondary);">${formatMoney(client.total_cost)}</span> /
                <span style="color:var(--success);">${formatMoney(client.total_profit)}</span>
              </div>
            </div>
            <div class="kpi-card ${client.total_remaining > 0 ? 'debt-highlight' : ''}">
              <div class="kpi-label">المدفوع / المتبقي</div>
              <div class="kpi-value num" style="font-size:19px;">
                <span style="color:var(--success);">${formatMoney(client.total_paid)}</span> /
                <span style="color:${client.total_remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(client.total_remaining)}</span>
              </div>
            </div>
          </div>
        </div>

        <h3 style="margin:0 0 12px; font-size:18px; font-weight:800;">سجل طلبات العميل (${orders.length})</h3>
        ${
          orders.length === 0
            ? `<div class="card" style="text-align:center; color:var(--text-muted);">لا توجد طلبات لهذا العميل حتى الآن.</div>`
            : orders
                .map(
                  (o) => `
              <div class="order-profile-card ${o.remaining > 0 ? 'debt-highlight' : ''}">
                <div>
                  <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <span class="code-id badge badge-blue" style="font-size:14px;">${escapeHtml(o.id)}</span>
                      <span class="code-id badge badge-gray">${escapeHtml(o.invoice_id)}</span>
                      <span class="num" style="color:var(--text-secondary); font-size:14.5px;">📅 ${escapeHtml(o.order_date)}</span>
                      <span style="color:var(--text-muted); font-size:14px;">👤 المدخل: ${escapeHtml(o.created_by)}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                      ${
                        o.needsCost
                          ? `<button type="button" class="btn btn-warning btn-sm" data-edit-order="${escapeHtml(o.id)}">🧮 حساب التكلفة</button>`
                          : ''
                      }
                      ${
                        o.remaining > 0
                          ? `<button type="button" class="btn btn-success btn-sm" data-pay-order="${escapeHtml(o.id)}">💳 سداد المتبقي (${formatMoney(o.remaining)})</button>`
                          : `<span class="badge badge-green">✓ مسدد</span>`
                      }
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-order="${escapeHtml(o.id)}">تعديل</button>
                      <button type="button" class="btn btn-danger btn-sm" data-delete-order="${escapeHtml(o.id)}">حذف</button>
                    </div>
                  </div>

                  <div class="order-metrics-row">
                    <div class="metric-chip">التكلفة<strong class="num">${o.needsCost ? '<span style="color:var(--warning);">بانتظار الحساب</span>' : formatMoney(o.cost)}</strong></div>
                    <div class="metric-chip">المبيع كامل<strong class="num" style="color:var(--primary);">${formatMoney(o.total_sale)}</strong></div>
                    <div class="metric-chip">المدفوع<strong class="num" style="color:var(--success);">${formatMoney(o.paid)}</strong></div>
                    <div class="metric-chip ${o.remaining > 0 ? 'debt-highlight' : ''}">المتبقي<strong class="num" style="color:${o.remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(o.remaining)}</strong></div>
                    <div class="metric-chip">الربح<strong class="num" style="color:var(--success);">${formatMoney(o.profit)}</strong></div>
                  </div>

                  ${o.notes ? `<div style="font-size:14.5px; color:var(--text-secondary);"><strong>ملاحظات:</strong> ${escapeHtml(o.notes)}</div>` : ''}
                </div>

                <div class="order-photo-box" ${o.photo_path ? `data-zoom-src="${escapeHtml(o.photo_path)}" data-zoom-cap="${escapeHtml(o.id + ' — ' + o.client_name)}"` : ''}>
                  ${
                    o.photo_path
                      ? `<img src="${escapeHtml(o.photo_path)}" alt="صورة الطلب ${escapeHtml(o.id)}" />
                         <span class="order-photo-zoom-hint">🔍 تكبير</span>`
                      : `<span style="color:var(--text-muted); font-size:14px;">لا توجد صورة مرفقة</span>`
                  }
                </div>
              </div>
            `
                )
                .join('')
        }
      `
      }
    </div>
  `;

  const searchInput = container.querySelector('#profile-client-search') as HTMLInputElement;
  const selectEl = container.querySelector('#profile-client-select') as HTMLSelectElement;

  searchInput?.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    const filtered = clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
    );
    selectEl.innerHTML = filtered
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === activeId ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)})${c.total_remaining > 0 ? ` — متبقي: ${formatMoney(c.total_remaining)}` : ''}</option>`
      )
      .join('');
    if (filtered.length === 1 && filtered[0].id !== activeId) {
      ctx.onSelectClient(filtered[0].id);
    }
  });

  selectEl?.addEventListener('change', () => {
    if (selectEl.value) {
      soundEngine.click();
      ctx.onSelectClient(selectEl.value);
    }
  });

  container.querySelector('#profile-new-order-btn')?.addEventListener('click', () => {
    if (client) {
      soundEngine.click();
      ctx.onNewOrderForClient(client.id);
    }
  });

  container.querySelector('#profile-delete-client-btn')?.addEventListener('click', () => {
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

  container.querySelectorAll('[data-pay-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = (btn as HTMLElement).dataset.payOrder;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) {
        openPaymentModal(ord, ctx.receivedBy);
      }
    });
  });

  container.querySelectorAll('[data-edit-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = (btn as HTMLElement).dataset.editOrder;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) {
        openEditOrderModal(ord);
      }
    });
  });

  container.querySelectorAll('[data-delete-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = (btn as HTMLElement).dataset.deleteOrder;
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

  container.querySelectorAll('[data-zoom-src]').forEach((box) => {
    box.addEventListener('click', () => {
      const el = box as HTMLElement;
      if (el.dataset.zoomSrc) {
        openLightbox(el.dataset.zoomSrc, el.dataset.zoomCap || '');
      }
    });
  });
}
