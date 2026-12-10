import { MaterialPrice } from '../types';
import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, formatMoney, parseNumberInput } from '../utils';
import { showToast } from './modals';

let materialSearch = '';
let editingId: string | null = null;

export function renderMaterialsView(container: HTMLElement): void {
  const all = store.getSnapshot().materials_prices;
  const q = materialSearch.trim().toLowerCase();
  const filtered = all.filter(
    (m) =>
      !q ||
      m.material_name.toLowerCase().includes(q) ||
      m.thickness.toLowerCase().includes(q) ||
      m.id.toLowerCase().includes(q) ||
      m.notes.toLowerCase().includes(q)
  );
  const editing: MaterialPrice | undefined = editingId ? all.find((m) => m.id === editingId) : undefined;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">🪵 مرجع أسعار المواد والألواح</h2>
          <p class="card-subtitle">جدول منفصل لإدارة أسعار الخامات (بلكسي، MDF، خشب) كمرجع سريع أثناء التسعير اليدوي</p>
        </div>
        <div class="seq-chip">المعرف القادم: <span class="code-id">${escapeHtml(editing ? editing.id : store.getNextMaterialId())}</span></div>
      </div>

      <div id="material-form" style="background:var(--bg); border:1px solid var(--border); border-radius:12px; padding:16px; margin-bottom:18px;">
        <div style="font-weight:800; margin-bottom:12px; color:var(--primary);">
          ${editing ? `✏️ تعديل المادة: ${escapeHtml(editing.material_name)} (${escapeHtml(editing.id)})` : '➕ إضافة خامة / مادة جديدة'}
        </div>
        <div class="grid-4">
          <div class="form-group">
            <label class="form-label">اسم المادة *</label>
            <input type="text" id="mat-name" class="form-input" placeholder="مثال: بلكسي أسود" value="${escapeHtml(editing?.material_name || '')}" autocomplete="off" />
          </div>
          <div class="form-group">
            <label class="form-label">السماكة</label>
            <input type="text" id="mat-thickness" class="form-input" placeholder="مثال: 3 مم" value="${escapeHtml(editing?.thickness || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">مقاس اللوح المرجعي</label>
            <input type="text" id="mat-dims" class="form-input" placeholder="122×244 سم" value="${escapeHtml(editing?.sheet_dimensions || '122×244 سم')}" />
          </div>
          <div class="form-group">
            <label class="form-label">وحدة القياس</label>
            <input type="text" id="mat-unit" class="form-input" placeholder="لوح / سم² / قطعة" value="${escapeHtml(editing?.unit || 'لوح')}" />
          </div>
        </div>
        <div class="grid-4">
          <div class="form-group">
            <label class="form-label">تكلفة اللوح</label>
            <input type="text" inputmode="decimal" id="mat-cost" class="form-input num" value="${editing?.sheet_cost ?? ''}" placeholder="0" />
          </div>
          <div class="form-group">
            <label class="form-label">سعر البيع مفرق</label>
            <input type="text" inputmode="decimal" id="mat-retail" class="form-input num" value="${editing?.retail_price ?? ''}" placeholder="0" />
          </div>
          <div class="form-group">
            <label class="form-label">سعر البيع جملة</label>
            <input type="text" inputmode="decimal" id="mat-wholesale" class="form-input num" value="${editing?.wholesale_price ?? ''}" placeholder="0" />
          </div>
          <div class="form-group">
            <label class="form-label">تكلفة القص/التشغيل</label>
            <input type="text" inputmode="decimal" id="mat-cut" class="form-input num" value="${editing?.cutting_rate ?? ''}" placeholder="0" />
          </div>
        </div>
        <div style="display:flex; gap:12px; align-items:flex-end; flex-wrap:wrap;">
          <div class="form-group" style="flex:1; min-width:220px; margin-bottom:0;">
            <label class="form-label">ملاحظات</label>
            <input type="text" id="mat-notes" class="form-input" value="${escapeHtml(editing?.notes || '')}" placeholder="ملاحظات فنية أو مورد المادة..." />
          </div>
          <button type="button" id="mat-submit-btn" class="btn btn-primary">${editing ? '💾 حفظ التعديلات' : '➕ إضافة للمرجع'}</button>
          ${editing ? '<button type="button" id="mat-cancel-edit" class="btn btn-secondary">إلغاء التعديل</button>' : ''}
        </div>
      </div>

      <div class="filter-bar">
        <input type="text" id="mat-search" class="form-input" style="max-width:340px;" placeholder="بحث سريع في أسعار المواد..." value="${escapeHtml(materialSearch)}" />
        <span style="color:var(--text-muted); font-size:14.5px;">إجمالي الخامات: <strong class="num">${filtered.length}</strong></span>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>المعرف</th>
              <th>المادة / الخامة</th>
              <th>السماكة</th>
              <th>مقاس اللوح</th>
              <th>تكلفة اللوح</th>
              <th>سعر مفرق</th>
              <th>سعر جملة</th>
              <th>القص/التشغيل</th>
              <th>الوحدة</th>
              <th>ملاحظات</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            ${
              filtered.length === 0
                ? '<tr><td colspan="11" style="text-align:center; padding:20px; color:var(--text-muted);">لا توجد مواد مطابقة</td></tr>'
                : filtered
                    .map(
                      (m) => `
                <tr>
                  <td><span class="code-id">${escapeHtml(m.id)}</span></td>
                  <td><strong>${escapeHtml(m.material_name)}</strong></td>
                  <td>${escapeHtml(m.thickness)}</td>
                  <td class="num">${escapeHtml(m.sheet_dimensions)}</td>
                  <td class="num">${formatMoney(m.sheet_cost)}</td>
                  <td class="num" style="color:var(--primary); font-weight:700;">${formatMoney(m.retail_price)}</td>
                  <td class="num" style="color:var(--success); font-weight:700;">${formatMoney(m.wholesale_price)}</td>
                  <td class="num">${formatMoney(m.cutting_rate)}</td>
                  <td>${escapeHtml(m.unit)}</td>
                  <td style="font-size:14px; color:var(--text-secondary);">${escapeHtml(m.notes || '—')}</td>
                  <td>
                    <div style="display:flex; gap:6px;">
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-mat="${escapeHtml(m.id)}">تعديل</button>
                      <button type="button" class="btn btn-danger btn-sm" data-del-mat="${escapeHtml(m.id)}">حذف</button>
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
    </div>
  `;

  container.querySelector('#mat-submit-btn')?.addEventListener('click', () => {
    const nameEl = container.querySelector('#mat-name') as HTMLInputElement;
    const name = nameEl.value.trim();
    if (!name) {
      soundEngine.warning();
      showToast('يرجى إدخال اسم المادة أولاً', 'danger');
      nameEl.focus();
      return;
    }
    const costVal = parseNumberInput((container.querySelector('#mat-cost') as HTMLInputElement).value);
    const retailVal = parseNumberInput((container.querySelector('#mat-retail') as HTMLInputElement).value);
    const wholesaleVal = parseNumberInput((container.querySelector('#mat-wholesale') as HTMLInputElement).value);
    const cutVal = parseNumberInput((container.querySelector('#mat-cut') as HTMLInputElement).value);

    editingId = null;
    store.upsertMaterial({
      id: editing?.id,
      material_name: name,
      thickness: (container.querySelector('#mat-thickness') as HTMLInputElement).value,
      sheet_dimensions: (container.querySelector('#mat-dims') as HTMLInputElement).value,
      sheet_cost: Number.isFinite(costVal) ? costVal : 0,
      retail_price: Number.isFinite(retailVal) ? retailVal : 0,
      wholesale_price: Number.isFinite(wholesaleVal) ? wholesaleVal : 0,
      cutting_rate: Number.isFinite(cutVal) ? cutVal : 0,
      unit: (container.querySelector('#mat-unit') as HTMLInputElement).value || 'لوح',
      notes: (container.querySelector('#mat-notes') as HTMLInputElement).value,
    });
    soundEngine.save();
    showToast(editing ? 'تم تحديث سعر المادة بنجاح' : 'تمت إضافة المادة إلى جدول الأسعار', 'success');
  });

  container.querySelector('#mat-cancel-edit')?.addEventListener('click', () => {
    soundEngine.click();
    editingId = null;
    renderMaterialsView(container);
  });

  const searchInput = container.querySelector('#mat-search') as HTMLInputElement;
  searchInput?.addEventListener('input', () => {
    materialSearch = searchInput.value;
    renderMaterialsView(container);
    const next = container.querySelector('#mat-search') as HTMLInputElement | null;
    if (next) {
      next.focus();
      next.setSelectionRange(next.value.length, next.value.length);
    }
  });

  container.querySelectorAll('[data-edit-mat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      editingId = (btn as HTMLElement).dataset.editMat || null;
      renderMaterialsView(container);
    });
  });

  container.querySelectorAll('[data-del-mat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.delMat;
      if (id) {
        soundEngine.warning();
        store.deleteMaterial(id);
        showToast(`تم حذف المادة ${id}`, 'warning');
      }
    });
  });
}
