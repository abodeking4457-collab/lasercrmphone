import { store } from '../store';
import { soundEngine } from '../audio';
import { downloadCSV, escapeHtml, formatDateTimeAr, formatMoney, parseNumberInput } from '../utils';
import { openConfirmModal, showToast } from './modals';

let expenseSearchQuery = '';

const QUICK_EXPENSE_NOTES = ['منظفات', 'تدفئة', 'دفعة للموظف', 'كهرباء / إيجار', 'صيانة ماكينة'];

export function renderExpensesView(container: HTMLElement): void {
  const db = store.getSnapshot();
  const summary = store.getFinancialSummary();
  const nextExpenseId = store.getNextExpenseId();
  const q = expenseSearchQuery.trim().toLowerCase();

  const expensesAll = db.expenses || [];
  const filteredExpenses = expensesAll.filter((e) => {
    if (!q) return true;
    return (
      e.id.toLowerCase().includes(q) ||
      e.note.toLowerCase().includes(q) ||
      e.created_by.toLowerCase().includes(q) ||
      formatDateTimeAr(e.created_at).toLowerCase().includes(q)
    );
  });

  container.innerHTML = `
    <div class="grid-3" style="margin-bottom:14px;">
      <div class="kpi-card" style="background:var(--warning-soft); border-color:#fcd34d;">
        <div class="kpi-label" style="color:var(--warning);">إجمالي المصاريف (${expensesAll.length})</div>
        <div class="kpi-value num" style="color:var(--danger);">${formatMoney(summary.totalExpenses)}</div>
        <div class="kpi-sub">تُخصم تلقائياً من صافي الأرباح والخزينة</div>
      </div>
      <div class="kpi-card" style="background:var(--primary-soft); border-color:#bfdbfe;">
        <div class="kpi-label" style="color:var(--primary);">الموجود في الخزينة (الصندوق)</div>
        <div class="kpi-value num" style="color:${summary.cashbox >= 0 ? 'var(--primary)' : 'var(--danger)'};">${formatMoney(summary.cashbox)}</div>
        <div class="kpi-sub">المدفوع (<span class="num">${formatMoney(summary.totalPaid)}</span>) − المصاريف (<span class="num">${formatMoney(summary.totalExpenses)}</span>)</div>
      </div>
      <div class="kpi-card" style="background:${summary.netProfit >= 0 ? 'var(--success-soft)' : 'var(--danger-bg)'}; border-color:${summary.netProfit >= 0 ? '#a7f3d0' : 'var(--danger-border)'};">
        <div class="kpi-label" style="color:${summary.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">صافي الأرباح بعد المصاريف</div>
        <div class="kpi-value num" style="color:${summary.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(summary.netProfit)}</div>
        <div class="kpi-sub">أرباح الطلبات (<span class="num">${formatMoney(summary.ordersProfit)}</span>) − المصاريف (<span class="num">${formatMoney(summary.totalExpenses)}</span>)</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">💸 إضافة مصروف جديد</h2>
          <p class="card-subtitle">يُسجّل التاريخ والوقت تلقائياً وتُخصم القيمة مباشرة من الأرباح والخزينة</p>
        </div>
        <div class="seq-chip">رقم المصروف القادم: <span class="code-id">${escapeHtml(nextExpenseId)}</span></div>
      </div>

      <div id="add-expense-form">
        <div class="grid-3" style="align-items:end;">
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="expense-amount">قيمة المصروف *</label>
            <input type="text" inputmode="decimal" id="expense-amount" class="form-input num" placeholder="مثال: 150" autocomplete="off" />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="expense-note">ملاحظة / على ماذا صُرفت القيمة *</label>
            <input type="text" id="expense-note" class="form-input" placeholder="مثال: منظفات، تدفئة، دفعة للموظف..." autocomplete="off" />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <button type="button" id="expense-submit-btn" class="btn btn-primary" style="width:100%; padding:11px 18px;">
              💾 تسجيل المصروف الآن
            </button>
          </div>
        </div>

        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:12px;">
          <span style="font-size:13.5px; color:var(--text-muted); font-weight:700;">بنود سريعة:</span>
          ${QUICK_EXPENSE_NOTES.map(
            (label) =>
              `<button type="button" class="btn btn-secondary btn-sm" data-quick-exp-note="${escapeHtml(label)}">${escapeHtml(label)}</button>`
          ).join('')}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">📋 سجل المصاريف (${expensesAll.length})</h3>
          <p class="card-subtitle">كافة المصروفات المسجلة بالتاريخ والوقت مع إمكانية البحث والحذف</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <input type="text" id="expense-search" class="form-input" style="max-width:280px; padding:8px 12px;" placeholder="بحث في الملاحظات أو التاريخ..." value="${escapeHtml(expenseSearchQuery)}" />
          <button type="button" id="export-expenses-csv-btn" class="btn btn-success btn-sm">📥 تصدير CSV</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>رقم المصروف</th>
              <th>التاريخ والوقت</th>
              <th>القيمة</th>
              <th>الملاحظة (بند الصرف)</th>
              <th>بواسطة</th>
              <th>إجراء</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredExpenses.length === 0
                ? '<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد مصاريف مسجلة بعد.</td></tr>'
                : filteredExpenses
                    .map(
                      (exp) => `
                <tr>
                  <td><span class="code-id">${escapeHtml(exp.id)}</span></td>
                  <td class="num">${formatDateTimeAr(exp.created_at)}</td>
                  <td class="num" style="font-weight:800; color:var(--danger);">${formatMoney(exp.amount)}</td>
                  <td><strong>${escapeHtml(exp.note)}</strong></td>
                  <td>${escapeHtml(exp.created_by)}</td>
                  <td>
                    <button type="button" class="btn btn-danger btn-sm" data-delete-expense="${escapeHtml(exp.id)}">حذف</button>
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

  const amountInput = container.querySelector('#expense-amount') as HTMLInputElement;
  const noteInput = container.querySelector('#expense-note') as HTMLInputElement;

  container.querySelectorAll('[data-quick-exp-note]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundEngine.click();
      const label = (btn as HTMLElement).dataset.quickExpNote || '';
      noteInput.value = label;
      if (!amountInput.value.trim()) {
        amountInput.focus();
      } else {
        noteInput.focus();
      }
    });
  });

  const handleSaveExpense = () => {
    const amount = parseNumberInput(amountInput.value);
    const note = noteInput.value.trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      soundEngine.warning();
      showToast('يرجى إدخال قيمة المصروف أكبر من صفر', 'danger');
      amountInput.focus();
      return;
    }

    if (!note) {
      soundEngine.warning();
      showToast('يرجى كتابة ملاحظة توضح على ماذا صُرفت القيمة', 'danger');
      noteInput.focus();
      return;
    }

    const res = store.createExpense({
      amount,
      note,
      created_by: 'المدير',
    });

    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر تسجيل المصروف', 'danger');
      return;
    }

    soundEngine.save();
    showToast(`تم تسجيل المصروف ${res.expense?.id} بقيمة ${formatMoney(amount)} وخصمه من الأرباح والخزينة`, 'success');

    const nextAmount = document.getElementById('expense-amount') as HTMLInputElement | null;
    if (nextAmount) nextAmount.focus();
  };

  container.querySelector('#expense-submit-btn')?.addEventListener('click', handleSaveExpense);
  [amountInput, noteInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSaveExpense();
      }
    });
  });

  const searchInput = container.querySelector('#expense-search') as HTMLInputElement;
  searchInput?.addEventListener('input', () => {
    expenseSearchQuery = searchInput.value;
    renderExpensesView(container);
    const nextSearch = container.querySelector('#expense-search') as HTMLInputElement | null;
    if (nextSearch) {
      nextSearch.focus();
      nextSearch.setSelectionRange(nextSearch.value.length, nextSearch.value.length);
    }
  });

  container.querySelector('#export-expenses-csv-btn')?.addEventListener('click', () => {
    soundEngine.save();
    downloadCSV(
      'laser_crm_expenses.csv',
      ['رقم المصروف', 'التاريخ والوقت', 'القيمة', 'الملاحظة', 'بواسطة'],
      filteredExpenses.map((e) => [e.id, formatDateTimeAr(e.created_at), e.amount, e.note, e.created_by])
    );
    showToast('تم تصدير سجل المصاريف بصيغة CSV بنجاح', 'success');
  });

  container.querySelectorAll('[data-delete-expense]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const expId = (btn as HTMLElement).dataset.deleteExpense;
      const exp = (store.getSnapshot().expenses || []).find((e) => e.id === expId);
      if (!exp) return;
      openConfirmModal({
        title: 'تأكيد حذف المصروف',
        message: `هل أنت متأكد من حذف المصروف ${exp.id} (${exp.note}) بقيمة ${formatMoney(exp.amount)}؟`,
        detail: 'سيتم حذف المصروف وإعادة القيمة تلقائياً إلى صافي الأرباح والخزينة.',
        confirmLabel: 'حذف المصروف',
        onConfirm: () => {
          const res = store.deleteExpense(exp.id);
          if (!res.ok) {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف المصروف', 'danger');
            return;
          }
          soundEngine.warning();
          showToast(`تم حذف المصروف ${exp.id} وتحديث الأرباح والخزينة`, 'warning');
        },
      });
    });
  });
}
