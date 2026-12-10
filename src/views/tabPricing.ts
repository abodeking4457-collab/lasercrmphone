import { PricingItem } from '../types';
import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, formatSyp, formatUsd, parseNumberInput } from '../utils';
import { printPricingTable } from '../print';
import { openConfirmModal, showToast } from './modals';

let adminPricingSearch = '';
let adminStockFilter: 'all' | 'available' | 'out' = 'all';
let editingPricingId: string | null = null;

let empPricingSearch = '';
let empStockFilter: 'all' | 'available' | 'out' = 'all';

export function renderAdminPricingView(container: HTMLElement): void {
  const db = store.getSnapshot();
  const usdRate = db.usdExchangeRate || 15000;
  const hourlyUsd = db.hourlyRateUsd ?? 0;
  const hourlySyp = hourlyUsd * usdRate;
  const hourlyNote = db.hourlyRateNote || '';

  const allItems = db.pricingItems || [];
  const outOfStockCount = allItems.filter((item) => item.isOutOfStock).length;
  const availableCount = allItems.length - outOfStockCount;

  const q = adminPricingSearch.trim().toLowerCase();
  const filtered = allItems.filter((item) => {
    if (adminStockFilter === 'available' && item.isOutOfStock) return false;
    if (adminStockFilter === 'out' && !item.isOutOfStock) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.notes.toLowerCase().includes(q)
    );
  });

  const editing: PricingItem | undefined = editingPricingId
    ? allItems.find((item) => item.id === editingPricingId)
    : undefined;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">💲 إعدادات سعر الصرف وتسعير الساعة (بالدولار الأمريكي)</h2>
          <p class="card-subtitle">تُحسب أسعار الليرة السورية تلقائياً في صفحة الموظف بضرب السعر بالدولار في سعر الصرف المعتمد</p>
        </div>
        <div class="seq-chip">
          <span>سعر الصرف الحالي:</span>
          <strong id="prc-header-rate-chip"><span class="num">1$</span> = <span class="num">${formatSyp(usdRate)}</span> ل.س</strong>
        </div>
      </div>

      <div class="grid-3" style="align-items:end;">
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="pricing-usd-rate">
            <span>سعر صرف الدولار (ل.س / $) *</span>
          </label>
          <input
            type="text"
            inputmode="decimal"
            id="pricing-usd-rate"
            class="form-input num"
            value="${usdRate}"
            placeholder="مثال: 15000"
            autocomplete="off"
          />
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="pricing-hourly-usd">
            <span>تسعير الساعة الواحدة ($)</span>
            <span class="badge badge-blue" id="pricing-hourly-syp-preview">= <span class="num">${formatSyp(hourlySyp)}</span> ل.س</span>
          </label>
          <input
            type="text"
            inputmode="decimal"
            id="pricing-hourly-usd"
            class="form-input num"
            value="${hourlyUsd}"
            placeholder="مثال: 10"
            autocomplete="off"
          />
        </div>

        <div class="form-group" style="margin-bottom:0;">
          <button type="button" id="pricing-save-settings-btn" class="btn btn-primary" style="width:100%; padding:11px 16px;">
            💾 حفظ سعر الصرف والساعة
          </button>
        </div>
      </div>

      <div class="form-group" style="margin-top:12px; margin-bottom:0;">
        <label class="form-label" for="pricing-hourly-note">
          <span>ملاحظة عامة للطلبات طويلة المدة (تظهر للموظف أعلى جدول التسعير)</span>
        </label>
        <input
          type="text"
          id="pricing-hourly-note"
          class="form-input"
          value="${escapeHtml(hourlyNote)}"
          placeholder="مثال: للطلبات التي تعتمد على الوقت الطويل يُحتسب التسعير حسب الساعة الواحدة..."
          autocomplete="off"
        />
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">${editing ? `✏️ تعديل تسعيرة المادة: ${escapeHtml(editing.name)}` : '➕ إضافة مادة جديدة للتسعير (لكل 1 سم بالدولار)'}</h2>
          <p class="card-subtitle">أدخل أسعار المفرق والجملة بالدولار الأمريكي للـ 1 سم وحدد توفر المادة وملاحظاتها</p>
        </div>
        <div class="seq-chip">المعرف: <span class="code-id">${escapeHtml(editing ? editing.id : store.getNextPricingId())}</span></div>
      </div>

      <div id="pricing-item-form" style="background:var(--bg); border:1px solid var(--border); border-radius:12px; padding:16px;">
        <div class="grid-4">
          <div class="form-group">
            <label class="form-label" for="prc-name">اسم المادة *</label>
            <input
              type="text"
              id="prc-name"
              class="form-input"
              placeholder="مثال: بلكسي أسود 3 مم"
              value="${escapeHtml(editing?.name || '')}"
              autocomplete="off"
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="prc-retail-usd">
              <span>سعر المفرق ($ / 1 سم) *</span>
              <span class="form-hint num" id="prc-retail-syp-live">${editing ? `≈ ${formatSyp(editing.retailUsd * usdRate)} ل.س` : '≈ 0 ل.س'}</span>
            </label>
            <input
              type="text"
              inputmode="decimal"
              id="prc-retail-usd"
              class="form-input num"
              placeholder="مثال: 0.05"
              value="${editing ? editing.retailUsd : ''}"
              autocomplete="off"
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="prc-wholesale-usd">
              <span>سعر الجملة ($ / 1 سم) *</span>
              <span class="form-hint num" id="prc-wholesale-syp-live">${editing ? `≈ ${formatSyp(editing.wholesaleUsd * usdRate)} ل.س` : '≈ 0 ل.س'}</span>
            </label>
            <input
              type="text"
              inputmode="decimal"
              id="prc-wholesale-usd"
              class="form-input num"
              placeholder="مثال: 0.035"
              value="${editing ? editing.wholesaleUsd : ''}"
              autocomplete="off"
            />
          </div>

          <div class="form-group">
            <label class="form-label" for="prc-stock">حالة توفر المادة</label>
            <select id="prc-stock" class="form-select">
              <option value="available" ${!editing?.isOutOfStock ? 'selected' : ''}>✓ متوفرة في الورشة</option>
              <option value="out" ${editing?.isOutOfStock ? 'selected' : ''}>⚠️ انتهت المادة (غير متوفرة)</option>
            </select>
          </div>
        </div>

        <div style="display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap;">
          <div class="form-group" style="flex:1; min-width:240px; margin-bottom:0;">
            <label class="form-label" for="prc-notes">ملاحظات (الوقت الطويل، تفاصيل القص، تنبيهات للموظف...)</label>
            <input
              type="text"
              id="prc-notes"
              class="form-input"
              value="${escapeHtml(editing?.notes || '')}"
              placeholder="مثال: إذا كان الطلب يحتاج وقتاً طويلاً يُضاف تسعير الساعة الواحدة"
              autocomplete="off"
            />
          </div>
          <button type="button" id="prc-submit-btn" class="btn btn-primary">
            ${editing ? '💾 حفظ التعديلات' : '➕ إضافة إلى جدول التسعير'}
          </button>
          ${editing ? '<button type="button" id="prc-cancel-edit" class="btn btn-secondary">إلغاء التعديل</button>' : ''}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">📋 جدول تسعير المواد (${allItems.length})</h3>
          <p class="card-subtitle">
            متوفرة: <strong class="num" style="color:var(--success);">${availableCount}</strong>
            &nbsp;|&nbsp;
            انتهت المادة: <strong class="num" style="color:${outOfStockCount > 0 ? 'var(--danger)' : 'var(--text-muted)'};">${outOfStockCount}</strong>
            &nbsp;|&nbsp;
            اضغط على حالة المادة للتبديل السريع بين متوفرة ومنتهية
          </p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <input
            type="text"
            id="prc-admin-search"
            class="form-input"
            style="max-width:260px; padding:8px 12px;"
            placeholder="بحث باسم المادة أو الملاحظات..."
            value="${escapeHtml(adminPricingSearch)}"
          />
          <button type="button" class="btn btn-sm ${adminStockFilter === 'all' ? 'btn-primary' : 'btn-secondary'}" data-admin-prc-filter="all">الكل (${allItems.length})</button>
          <button type="button" class="btn btn-sm ${adminStockFilter === 'available' ? 'btn-success' : 'btn-secondary'}" data-admin-prc-filter="available">متوفرة (${availableCount})</button>
          <button type="button" class="btn btn-sm ${adminStockFilter === 'out' ? 'btn-danger' : 'btn-secondary'}" data-admin-prc-filter="out">انتهت المادة (${outOfStockCount})</button>
          <button type="button" id="prc-admin-print-btn" class="btn btn-secondary btn-sm">🖨️ طباعة</button>
          <button type="button" id="prc-admin-pdf-btn" class="btn btn-primary btn-sm">📄 PDF</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>اسم المادة</th>
              <th>المفرق ($ / 1 سم)</th>
              <th>الجملة ($ / 1 سم)</th>
              <th>انتهاء المادة</th>
              <th>ملاحظات</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length === 0
                ? '<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد مواد مطابقة في جدول التسعير.</td></tr>'
                : filtered
                    .map((item) => {
                      const retailSyp = item.retailUsd * usdRate;
                      const wholesaleSyp = item.wholesaleUsd * usdRate;
                      return `
                        <tr class="${item.isOutOfStock ? 'debt-highlight' : ''}">
                          <td>
                            <div style="font-weight:800; color:var(--text);">${escapeHtml(item.name)}</div>
                            <span class="code-id" style="color:var(--text-muted); font-size:12px;">${escapeHtml(item.id)}</span>
                          </td>
                          <td>
                            <div class="num" style="font-weight:800; color:var(--primary);">$${formatUsd(item.retailUsd)}</div>
                            <div style="font-size:13px; color:var(--text-muted);"><span class="num">${formatSyp(retailSyp)}</span> ل.س</div>
                          </td>
                          <td>
                            <div class="num" style="font-weight:800; color:var(--success);">$${formatUsd(item.wholesaleUsd)}</div>
                            <div style="font-size:13px; color:var(--text-muted);"><span class="num">${formatSyp(wholesaleSyp)}</span> ل.س</div>
                          </td>
                          <td>
                            <button
                              type="button"
                              class="badge ${item.isOutOfStock ? 'badge-red' : 'badge-green'}"
                              style="cursor:pointer; border:${item.isOutOfStock ? '1px solid var(--danger-border)' : '1px solid #a7f3d0'}; font-family:var(--font-sans);"
                              data-toggle-prc-stock="${escapeHtml(item.id)}"
                              title="اضغط لتبديل حالة التوفر"
                            >
                              ${item.isOutOfStock ? '⚠️ انتهت المادة' : '✓ متوفرة'}
                            </button>
                          </td>
                          <td style="font-size:14px; color:var(--text-secondary); max-width:280px;">${escapeHtml(item.notes || '—')}</td>
                          <td>
                            <div style="display:flex; gap:6px;">
                              <button type="button" class="btn btn-secondary btn-sm" data-edit-prc="${escapeHtml(item.id)}">تعديل</button>
                              <button type="button" class="btn btn-danger btn-sm" data-del-prc="${escapeHtml(item.id)}">حذف</button>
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

  // Live preview for exchange rate & hourly rate
  const usdRateInput = container.querySelector('#pricing-usd-rate') as HTMLInputElement;
  const hourlyUsdInput = container.querySelector('#pricing-hourly-usd') as HTMLInputElement;
  const hourlyNoteInput = container.querySelector('#pricing-hourly-note') as HTMLInputElement;
  const hourlySypEl = container.querySelector('#pricing-hourly-syp-preview') as HTMLElement;
  const headerRateChipEl = container.querySelector('#prc-header-rate-chip') as HTMLElement;

  const retailInput = container.querySelector('#prc-retail-usd') as HTMLInputElement;
  const wholesaleInput = container.querySelector('#prc-wholesale-usd') as HTMLInputElement;
  const retailSypLiveEl = container.querySelector('#prc-retail-syp-live') as HTMLElement;
  const wholesaleSypLiveEl = container.querySelector('#prc-wholesale-syp-live') as HTMLElement;

  const refreshLivePreviews = () => {
    const r = parseNumberInput(usdRateInput.value);
    const activeRate = Number.isFinite(r) && r > 0 ? r : usdRate;
    const h = parseNumberInput(hourlyUsdInput.value);
    const activeHourly = Number.isFinite(h) && h >= 0 ? h : 0;

    if (headerRateChipEl) {
      headerRateChipEl.innerHTML = `<span class="num">1$</span> = <span class="num">${formatSyp(activeRate)}</span> ل.س`;
    }
    if (hourlySypEl) {
      hourlySypEl.innerHTML = `= <span class="num">${formatSyp(activeHourly * activeRate)}</span> ل.س`;
    }

    const retVal = parseNumberInput(retailInput.value);
    const whVal = parseNumberInput(wholesaleInput.value);
    if (retailSypLiveEl) {
      retailSypLiveEl.textContent = `≈ ${formatSyp((Number.isFinite(retVal) && retVal >= 0 ? retVal : 0) * activeRate)} ل.س`;
    }
    if (wholesaleSypLiveEl) {
      wholesaleSypLiveEl.textContent = `≈ ${formatSyp((Number.isFinite(whVal) && whVal >= 0 ? whVal : 0) * activeRate)} ل.س`;
    }
  };

  usdRateInput.addEventListener('input', refreshLivePreviews);
  hourlyUsdInput.addEventListener('input', refreshLivePreviews);
  retailInput.addEventListener('input', refreshLivePreviews);
  wholesaleInput.addEventListener('input', refreshLivePreviews);

  const savePricingSettings = () => {
    const rateVal = parseNumberInput(usdRateInput.value);
    const hourlyVal = parseNumberInput(hourlyUsdInput.value);
    const noteVal = hourlyNoteInput.value;

    if (!Number.isFinite(rateVal) || rateVal <= 0) {
      soundEngine.warning();
      showToast('يرجى إدخال سعر صرف دولار صحيح أكبر من صفر', 'danger');
      usdRateInput.focus();
      return;
    }
    if (!Number.isFinite(hourlyVal) || hourlyVal < 0) {
      soundEngine.warning();
      showToast('يرجى إدخال تسعيرة الساعة الواحدة بشكل صحيح', 'danger');
      hourlyUsdInput.focus();
      return;
    }

    const res = store.updatePricingSettings({
      usdExchangeRate: rateVal,
      hourlyRateUsd: hourlyVal,
      hourlyRateNote: noteVal,
    });

    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ الإعدادات', 'danger');
      return;
    }

    soundEngine.save();
    showToast(`تم تحديث سعر الصرف (${formatSyp(rateVal)} ل.س) وتسعيرة الساعة بنجاح`, 'success');
  };

  container.querySelector('#pricing-save-settings-btn')?.addEventListener('click', savePricingSettings);

  [usdRateInput, hourlyUsdInput, hourlyNoteInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        savePricingSettings();
      }
    });
  });

  // Save/update pricing item
  const handleSaveItem = () => {
    const nameEl = container.querySelector('#prc-name') as HTMLInputElement;
    const stockEl = container.querySelector('#prc-stock') as HTMLSelectElement;
    const notesEl = container.querySelector('#prc-notes') as HTMLInputElement;

    const name = nameEl.value.trim();
    const retailVal = parseNumberInput(retailInput.value);
    const wholesaleVal = parseNumberInput(wholesaleInput.value);

    if (!name) {
      soundEngine.warning();
      showToast('يرجى إدخال اسم المادة أولاً', 'danger');
      nameEl.focus();
      return;
    }
    if (!Number.isFinite(retailVal) || retailVal < 0) {
      soundEngine.warning();
      showToast('يرجى إدخال سعر المفرق بالدولار بشكل صحيح', 'danger');
      retailInput.focus();
      return;
    }
    if (!Number.isFinite(wholesaleVal) || wholesaleVal < 0) {
      soundEngine.warning();
      showToast('يرجى إدخال سعر الجملة بالدولار بشكل صحيح', 'danger');
      wholesaleInput.focus();
      return;
    }

    const wasEditing = Boolean(editing);
    editingPricingId = null;

    const res = store.upsertPricingItem({
      id: editing?.id,
      name,
      retailUsd: retailVal,
      wholesaleUsd: wholesaleVal,
      isOutOfStock: stockEl.value === 'out',
      notes: notesEl.value,
    });

    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ المادة', 'danger');
      return;
    }

    soundEngine.save();
    showToast(wasEditing ? 'تم تحديث تسعيرة المادة بنجاح' : 'تمت إضافة المادة إلى جدول التسعير', 'success');
  };

  container.querySelector('#prc-submit-btn')?.addEventListener('click', handleSaveItem);
  container.querySelector('#prc-cancel-edit')?.addEventListener('click', () => {
    soundEngine.click();
    editingPricingId = null;
    renderAdminPricingView(container);
  });

  [
    container.querySelector('#prc-name'),
    retailInput,
    wholesaleInput,
    container.querySelector('#prc-notes'),
  ].forEach((el) => {
    el?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') {
        e.preventDefault();
        handleSaveItem();
      }
    });
  });

  // Search & filter
  const searchInput = container.querySelector('#prc-admin-search') as HTMLInputElement;
  searchInput?.addEventListener('input', () => {
    adminPricingSearch = searchInput.value;
    renderAdminPricingView(container);
    const next = container.querySelector('#prc-admin-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-admin-prc-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      adminStockFilter = ((btn as HTMLElement).dataset.adminPrcFilter as 'all' | 'available' | 'out') || 'all';
      renderAdminPricingView(container);
    });
  });

  // Quick toggle stock status
  container.querySelectorAll('[data-toggle-prc-stock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.togglePrcStock;
      if (!id) return;
      const res = store.togglePricingItemStock(id);
      if (res.ok && res.item) {
        soundEngine.click();
        showToast(
          res.item.isOutOfStock
            ? `تم تعليم المادة "${res.item.name}" كـ (انتهت المادة)`
            : `تم تعليم المادة "${res.item.name}" كـ (متوفرة)`,
          res.item.isOutOfStock ? 'warning' : 'success'
        );
      }
    });
  });

  // Edit button
  container.querySelectorAll('[data-edit-prc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      editingPricingId = (btn as HTMLElement).dataset.editPrc || null;
      renderAdminPricingView(container);
      const nameEl = container.querySelector('#prc-name') as HTMLInputElement | null;
      nameEl?.focus();
    });
  });

  // Print & PDF for Admin Pricing table
  const handleAdminPricingPrint = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const res = await printPricingTable({
      items: filtered,
      usdRate,
      hourlyUsd,
      hourlyNote,
      isEmployeeView: false,
      action,
    });
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(action === 'pdf' ? 'تم تصدير جدول التسعير بصيغة PDF' : 'تم إرسال جدول التسعير للطباعة', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير جدول التسعير', 'danger');
    }
  };
  container.querySelector('#prc-admin-print-btn')?.addEventListener('click', () => {
    void handleAdminPricingPrint('print');
  });
  container.querySelector('#prc-admin-pdf-btn')?.addEventListener('click', () => {
    void handleAdminPricingPrint('pdf');
  });

  // Delete button with confirmation modal
  container.querySelectorAll('[data-del-prc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.delPrc;
      const item = (store.getSnapshot().pricingItems || []).find((p) => p.id === id);
      if (!item) return;
      openConfirmModal({
        title: 'تأكيد حذف المادة من التسعير',
        message: `هل أنت متأكد من حذف المادة "${item.name}" (${item.id}) من جدول التسعير؟`,
        detail: 'سيتم إزالة المادة فوراً من جدول تسعير الإدارة والموظفين.',
        confirmLabel: 'حذف المادة',
        onConfirm: () => {
          const res = store.deletePricingItem(item.id);
          if (!res.ok) {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف المادة', 'danger');
            return;
          }
          if (editingPricingId === item.id) {
            editingPricingId = null;
          }
          soundEngine.warning();
          showToast(`تم حذف المادة "${item.name}" من جدول التسعير`, 'warning');
        },
      });
    });
  });
}

export function renderEmployeePricingView(container: HTMLElement): void {
  const db = store.getSnapshot();
  const usdRate = db.usdExchangeRate || 15000;
  const hourlyUsd = db.hourlyRateUsd ?? 0;
  const hourlySyp = hourlyUsd * usdRate;
  const hourlyNote = db.hourlyRateNote || '';

  const allItems = db.pricingItems || [];
  const outOfStockCount = allItems.filter((item) => item.isOutOfStock).length;
  const availableCount = allItems.length - outOfStockCount;

  const q = empPricingSearch.trim().toLowerCase();
  const filtered = allItems.filter((item) => {
    if (empStockFilter === 'available' && item.isOutOfStock) return false;
    if (empStockFilter === 'out' && !item.isOutOfStock) return false;
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.notes.toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <div class="grid-3" style="margin-bottom:14px;">
      <div class="kpi-card" style="background:var(--primary-soft); border-color:#bfdbfe;">
        <div class="kpi-label" style="color:var(--primary);">⏱️ تسعيرة الساعة الواحدة (للطلبات طويلة المدة)</div>
        <div class="kpi-value" style="color:var(--primary);"><span class="num">${formatSyp(hourlySyp)}</span> <span style="font-size:15px; font-weight:700;">ل.س</span></div>
        <div class="kpi-sub">${escapeHtml(hourlyNote || 'تُطبق على الطلبات التي تتطلب وقت تشغيل طويل على الماكينة')}</div>
      </div>

      <div class="kpi-card" style="background:var(--success-soft); border-color:#a7f3d0;">
        <div class="kpi-label" style="color:var(--success);">✓ المواد المتوفرة حالياً</div>
        <div class="kpi-value num" style="color:var(--success);">${availableCount}</div>
        <div class="kpi-sub">الأسعار أدناه بالليرة السورية للـ 1 سم (محدثة تلقائياً من الإدارة)</div>
      </div>

      <div class="kpi-card" style="background:${outOfStockCount > 0 ? 'var(--danger-bg)' : 'var(--surface-muted)'}; border-color:${outOfStockCount > 0 ? 'var(--danger-border)' : 'var(--border)'};">
        <div class="kpi-label" style="color:${outOfStockCount > 0 ? 'var(--danger)' : 'var(--text-secondary)'};">⚠️ مواد منتهية (غير متوفرة)</div>
        <div class="kpi-value num" style="color:${outOfStockCount > 0 ? 'var(--danger)' : 'var(--text-muted)'};">${outOfStockCount}</div>
        <div class="kpi-sub">${outOfStockCount > 0 ? 'يُرجى عدم قبول طلبات جديدة للمواد المظللة بالأحمر' : 'جميع المواد متوفرة حالياً في الورشة'}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">💲 جدول التسعير بالليرة السورية (للقراءة فقط)</h2>
          <p class="card-subtitle">جميع الأسعار محسوبة تلقائياً بالليرة السورية للـ 1 سم وفق التسعيرة المعتمدة من المدير</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <input
            type="text"
            id="prc-emp-search"
            class="form-input"
            style="width:210px; padding:7px 12px;"
            placeholder="بحث عن اسم المادة..."
            value="${escapeHtml(empPricingSearch)}"
          />
          <button type="button" class="btn btn-sm ${empStockFilter === 'all' ? 'btn-primary' : 'btn-secondary'}" data-emp-prc-filter="all">الكل (${allItems.length})</button>
          <button type="button" class="btn btn-sm ${empStockFilter === 'available' ? 'btn-success' : 'btn-secondary'}" data-emp-prc-filter="available">متوفرة (${availableCount})</button>
          <button type="button" class="btn btn-sm ${empStockFilter === 'out' ? 'btn-danger' : 'btn-secondary'}" data-emp-prc-filter="out">انتهت المادة (${outOfStockCount})</button>
          <button type="button" id="prc-emp-print-btn" class="btn btn-secondary btn-sm">🖨️ طباعة</button>
          <button type="button" id="prc-emp-pdf-btn" class="btn btn-primary btn-sm">📄 PDF</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>اسم المادة</th>
              <th>سعر المفرق (ل.س / 1 سم)</th>
              <th>سعر الجملة (ل.س / 1 سم)</th>
              <th>حالة المادة</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length === 0
                ? '<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد مواد مطابقة في جدول التسعير.</td></tr>'
                : filtered
                    .map((item) => {
                      const retailSyp = item.retailUsd * usdRate;
                      const wholesaleSyp = item.wholesaleUsd * usdRate;
                      return `
                        <tr class="${item.isOutOfStock ? 'debt-highlight' : ''}">
                          <td>
                            <strong style="font-size:16px; color:${item.isOutOfStock ? 'var(--danger)' : 'var(--text)'};">${escapeHtml(item.name)}</strong>
                          </td>
                          <td style="font-size:16px; font-weight:800; color:var(--primary);">
                            <span class="num">${formatSyp(retailSyp)}</span> <span style="font-size:13px; font-weight:600;">ل.س</span>
                          </td>
                          <td style="font-size:16px; font-weight:800; color:var(--success);">
                            <span class="num">${formatSyp(wholesaleSyp)}</span> <span style="font-size:13px; font-weight:600;">ل.س</span>
                          </td>
                          <td>
                            ${
                              item.isOutOfStock
                                ? '<span class="badge badge-red">⚠️ انتهت المادة</span>'
                                : '<span class="badge badge-green">✓ متوفرة</span>'
                            }
                          </td>
                          <td style="font-size:14.5px; color:var(--text-secondary);">${escapeHtml(item.notes || '—')}</td>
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

  const searchInput = container.querySelector('#prc-emp-search') as HTMLInputElement;
  searchInput?.addEventListener('input', () => {
    empPricingSearch = searchInput.value;
    renderEmployeePricingView(container);
    const next = container.querySelector('#prc-emp-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-emp-prc-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      empStockFilter = ((btn as HTMLElement).dataset.empPrcFilter as 'all' | 'available' | 'out') || 'all';
      renderEmployeePricingView(container);
    });
  });

  const handleEmpPricingPrint = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const res = await printPricingTable({
      items: filtered,
      usdRate,
      hourlyUsd,
      hourlyNote,
      isEmployeeView: true,
      action,
    });
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(action === 'pdf' ? 'تم تصدير جدول التسعير بصيغة PDF' : 'تم إرسال جدول التسعير للطباعة', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير جدول التسعير', 'danger');
    }
  };
  container.querySelector('#prc-emp-print-btn')?.addEventListener('click', () => {
    void handleEmpPricingPrint('print');
  });
  container.querySelector('#prc-emp-pdf-btn')?.addEventListener('click', () => {
    void handleEmpPricingPrint('pdf');
  });
}
