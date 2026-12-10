import { Employee, EmployeeRole, Invoice, Order, Supplier, SupplierBill } from '../types';
import { store } from '../store';
import { soundEngine } from '../audio';
import { compressImageFile, escapeHtml, formatDateTimeAr, formatMoney, normalizeDigits, parseNumberInput, todayISO } from '../utils';
import { printSingleInvoice } from '../print';

let activeModalCleanup: (() => void) | null = null;

export function showToast(message: string, variant: 'info' | 'success' | 'warning' | 'danger' = 'info'): void {
  const root = document.getElementById('toast-root');
  if (!root) return;
  while (root.children.length >= 2) {
    root.firstElementChild?.remove();
  }
  const el = document.createElement('div');
  el.className = `toast ${variant}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3400);
}

export function closeModal(): void {
  if (activeModalCleanup) {
    activeModalCleanup();
    activeModalCleanup = null;
  }
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function openLightbox(imageSrc: string, caption = ''): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  soundEngine.click();
  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div style="text-align:center; max-width:94vw;" onclick="event.stopPropagation()">
        <img src="${escapeHtml(imageSrc)}" alt="معاينة صورة الطلب" class="lightbox-img" />
        ${caption ? `<div style="color:#fff; margin-top:10px; font-weight:700; font-size:15px;">${escapeHtml(caption)}</div>` : ''}
        <div style="margin-top:12px;">
          <button type="button" class="btn btn-secondary" data-close-modal>إغلاق المعاينة</button>
        </div>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });
}

export function openPaymentModal(order: Order, receivedBy: string, onSuccess?: () => void): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  soundEngine.click();

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog" onclick="event.stopPropagation()">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title">تسجيل دفعة سداد — <span class="code-id">${escapeHtml(order.id)}</span></h3>
            <p class="card-subtitle">العميل: <strong>${escapeHtml(order.client_name)}</strong> | الفاتورة: <span class="code-id">${escapeHtml(order.invoice_id)}</span></p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        <div class="preview-box" style="margin-top:0;">
          <div class="preview-item">
            <div class="preview-label">إجمالي المبيع</div>
            <div class="preview-value num">${formatMoney(order.total_sale)}</div>
          </div>
          <div class="preview-item">
            <div class="preview-label">المدفوع سابقاً</div>
            <div class="preview-value num" style="color:var(--success);">${formatMoney(order.paid)}</div>
          </div>
          <div class="preview-item debt-highlight">
            <div class="preview-label">المتبقي الحالي</div>
            <div class="preview-value num" style="color:var(--danger);">${formatMoney(order.remaining)}</div>
          </div>
        </div>

        <div id="payment-modal-form">
          <div class="form-group">
            <label class="form-label">
              <span>مبلغ الدفعة الآن</span>
              <button type="button" id="pay-full-quick" class="btn btn-secondary btn-sm">سداد كامل المتبقي (${formatMoney(order.remaining)})</button>
            </label>
            <input type="text" inputmode="decimal" id="pay-amount-input" class="form-input num" value="${order.remaining}" autocomplete="off" />
          </div>
          <div class="form-group">
            <label class="form-label">ملاحظة الدفعة (اختياري)</label>
            <input type="text" id="pay-notes-input" class="form-input" placeholder="مثال: نقدي / تحويل بنكي / سداد نهائي" autocomplete="off" />
          </div>
          <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:18px;">
            <button type="button" class="btn btn-secondary" data-close-modal>إلغاء</button>
            <button type="button" id="pay-submit-btn" class="btn btn-success">تأكيد السداد وتحديث الرصيد</button>
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  const amountInput = root.querySelector('#pay-amount-input') as HTMLInputElement;
  const notesInput = root.querySelector('#pay-notes-input') as HTMLInputElement;
  root.querySelector('#pay-full-quick')?.addEventListener('click', () => {
    amountInput.value = String(order.remaining);
  });

  const handlePaymentSubmit = () => {
    const amount = parseNumberInput(amountInput.value);
    const notes = notesInput.value;
    const res = store.recordPayment({
      order_id: order.id,
      amount,
      received_by: receivedBy,
      notes,
    });
    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر تسجيل الدفعة', 'danger');
      return;
    }
    soundEngine.payment();
    const isCleared = res.order && res.order.remaining === 0;
    showToast(
      isCleared
        ? `تم سداد كامل المتبقي للطلب ${order.id} — عادت الحالة إلى مسددة`
        : `تم تسجيل دفعة بمبلغ ${formatMoney(amount)} للطلب ${order.id}`,
      'success'
    );
    closeModal();
    onSuccess?.();
  };

  root.querySelector('#pay-submit-btn')?.addEventListener('click', handlePaymentSubmit);
  [amountInput, notesInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handlePaymentSubmit();
      }
    });
  });
}

export function openInvoicePreviewModal(invoice: Invoice): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  soundEngine.click();

  const db = store.getSnapshot();
  const order = db.orders.find((o) => o.id === invoice.order_id);
  const client = db.clients.find((c) => c.id === invoice.client_id);
  const payments = db.payments.filter((p) => p.invoice_id === invoice.id);

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog wide" onclick="event.stopPropagation()">
        <div class="card-header">
          <div>
            <h3 class="card-title">معاينة الفاتورة <span class="code-id">${escapeHtml(invoice.id)}</span></h3>
            <p class="card-subtitle">LASER CRM Desktop — فاتورة قياسية (بدون طباعة حرارية)</p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="invoice-print-btn">🖨️ طباعة مباشرة</button>
            <button type="button" class="btn btn-success btn-sm" id="invoice-pdf-btn">📄 تصدير PDF</button>
            <button type="button" class="btn btn-secondary btn-sm" data-close-modal>إغلاق</button>
          </div>
        </div>

        <div class="${invoice.remaining_amount > 0 ? 'debt-highlight' : ''}" style="border:1px solid var(--border-strong); border-radius:12px; padding:20px; background:#fff;">
          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:12px; border-bottom:1px solid var(--border); padding-bottom:14px; margin-bottom:16px;">
            <div>
              <div style="font-size:20px; font-weight:800;">ورشة ومطبعة الليزر — LASER CRM</div>
              <div style="color:var(--text-muted); font-size:14px;">كشف فاتورة عميل متزامن</div>
            </div>
            <div style="text-align:left;">
              <div>رقم الفاتورة: <span class="code-id">${escapeHtml(invoice.id)}</span></div>
              <div>رقم الطلب: <span class="code-id">${escapeHtml(invoice.order_id)}</span></div>
              <div>التاريخ: <span class="num">${escapeHtml(invoice.invoice_date)}</span></div>
            </div>
          </div>

          <div class="grid-2" style="margin-bottom:16px;">
            <div>
              <div style="font-size:13.5px; color:var(--text-muted);">بيانات العميل</div>
              <div style="font-size:17px; font-weight:800;">${escapeHtml(invoice.client_name)}</div>
              <div style="font-size:14.5px; color:var(--text-secondary);">المعرف: <span class="code-id">${escapeHtml(invoice.client_id)}</span> ${client?.phone ? `| الهاتف: <span class="num">${escapeHtml(client.phone)}</span>` : ''}</div>
            </div>
            <div style="text-align:left;">
              <div style="font-size:13.5px; color:var(--text-muted);">حالة السداد</div>
              <div style="margin-top:4px;">
                <span class="badge ${invoice.remaining_amount > 0 ? 'badge-red' : 'badge-green'}" style="font-size:15px;">${escapeHtml(invoice.status)}</span>
              </div>
            </div>
          </div>

          <div class="preview-box" style="margin-bottom:16px;">
            <div class="preview-item">
              <div class="preview-label">إجمالي الفاتورة</div>
              <div class="preview-value num">${formatMoney(invoice.total_amount)}</div>
            </div>
            <div class="preview-item">
              <div class="preview-label">المبلغ المدفوع</div>
              <div class="preview-value num" style="color:var(--success);">${formatMoney(invoice.paid_amount)}</div>
            </div>
            <div class="preview-item ${invoice.remaining_amount > 0 ? 'debt-highlight' : ''}">
              <div class="preview-label">المبلغ المتبقي</div>
              <div class="preview-value num" style="color:${invoice.remaining_amount > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(invoice.remaining_amount)}</div>
            </div>
          </div>

          ${invoice.notes ? `<div style="margin-bottom:14px;"><strong>ملاحظات الطلب:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}

          ${
            order?.photo_path
              ? `<div style="margin-bottom:14px;">
                  <div style="font-weight:700; margin-bottom:6px;">صورة الطلب المرفقة:</div>
                  <img src="${escapeHtml(order.photo_path)}" alt="صورة الطلب" style="max-height:170px; border-radius:8px; border:1px solid var(--border-strong);" />
                 </div>`
              : ''
          }

          <div>
            <div style="font-weight:800; margin-bottom:8px;">سجل الدفعات (${payments.length})</div>
            ${
              payments.length === 0
                ? '<div style="color:var(--text-muted); font-size:14.5px;">لا توجد دفعات مسجلة حتى الآن.</div>'
                : `<div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr><th>#</th><th>المبلغ</th><th>التاريخ والوقت</th><th>المستلم</th><th>ملاحظات</th></tr>
                      </thead>
                      <tbody>
                        ${payments
                          .map(
                            (p) => `
                          <tr>
                            <td class="num">${p.id}</td>
                            <td class="num" style="font-weight:700; color:var(--success);">${formatMoney(p.amount)}</td>
                            <td class="num">${formatDateTimeAr(p.paid_at)}</td>
                            <td>${escapeHtml(p.received_by)}</td>
                            <td>${escapeHtml(p.notes)}</td>
                          </tr>
                        `
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>`
            }
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });
  const handleInvoiceOutput = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const res = await printSingleInvoice(invoice, order, client, payments, action);
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(
        res.filePath
          ? `تم حفظ الفاتورة بصيغة PDF بنجاح`
          : action === 'pdf'
          ? 'تم فتح نافذة الحفظ بصيغة PDF'
          : 'تم إرسال الفاتورة للطباعة',
        'success'
      );
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير الفاتورة', 'danger');
    }
  };
  root.querySelector('#invoice-print-btn')?.addEventListener('click', () => {
    void handleInvoiceOutput('print');
  });
  root.querySelector('#invoice-pdf-btn')?.addEventListener('click', () => {
    void handleInvoiceOutput('pdf');
  });
}

export function openConfirmModal(options: {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
}): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  closeModal();
  soundEngine.warning();

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog" onclick="event.stopPropagation()" role="alertdialog" aria-modal="true">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title" style="color:var(--danger);">⚠️ ${escapeHtml(options.title)}</h3>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        <div style="font-size:16px; font-weight:700; color:var(--text); margin-bottom:10px;">
          ${escapeHtml(options.message)}
        </div>

        ${
          options.detail
            ? `<div class="debt-highlight" style="border:1px solid var(--danger-border); border-radius:10px; padding:12px 14px; color:#7f1d1d; font-size:14.5px; margin-bottom:16px;">
                ${escapeHtml(options.detail)}
              </div>`
            : ''
        }

        <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:18px;">
          <button type="button" class="btn btn-secondary" data-close-modal>${escapeHtml(options.cancelLabel || 'إلغاء')}</button>
          <button type="button" id="confirm-modal-ok-btn" class="btn btn-danger">${escapeHtml(options.confirmLabel || 'تأكيد الحذف')}</button>
        </div>
      </div>
    </div>
  `;

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };
  window.addEventListener('keydown', onKeyDown);
  activeModalCleanup = () => {
    window.removeEventListener('keydown', onKeyDown);
  };

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  root.querySelector('#confirm-modal-ok-btn')?.addEventListener('click', () => {
    closeModal();
    options.onConfirm();
  });
}

export function openEditOrderModal(order: Order, onSuccess?: () => void): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  closeModal();
  soundEngine.click();

  const clients = store.getSnapshot().clients;
  let currentPhotoPath = order.photo_path || '';

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog wide" onclick="event.stopPropagation()" role="dialog" aria-modal="true">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title">${order.needsCost ? '🧮 حساب تكلفة وتعديل الطلب' : '✏️ تعديل الطلب'} — <span class="code-id">${escapeHtml(order.id)}</span></h3>
            <p class="card-subtitle">الفاتورة المرتبطة: <span class="code-id">${escapeHtml(order.invoice_id)}</span> | المدخل: <strong>${escapeHtml(order.created_by)}</strong></p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        ${
          order.needsCost
            ? `<div style="background:var(--warning-soft); border:1.5px solid #f59e0b; color:#78350f; border-radius:10px; padding:10px 14px; font-size:14.5px; font-weight:700; margin-bottom:14px;">
                ⚠️ هذا الطلب أُضيف بواسطة الموظف (<strong>${escapeHtml(order.created_by)}</strong>) وهو بانتظار تسجيل التكلفة. أدخل قيمة التكلفة ثم اضغط حفظ لإزالة التنبيه.
              </div>`
            : ''
        }

        <div id="edit-order-modal-form">
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="edit-order-client">العميل *</label>
              <select id="edit-order-client" class="form-select">
                ${clients
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.id)}" ${c.id === order.client_id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)} — ${escapeHtml(c.tier)})</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="edit-order-date">تاريخ الطلب</label>
              <input type="date" id="edit-order-date" class="form-input num" value="${escapeHtml(order.order_date || todayISO())}" />
            </div>
          </div>

          <div class="grid-3">
            <div class="form-group">
              <label class="form-label" for="edit-order-cost">التكلفة *</label>
              <input type="text" inputmode="decimal" id="edit-order-cost" class="form-input num" value="${order.cost}" autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="edit-order-sale">المبيع كامل *</label>
              <input type="text" inputmode="decimal" id="edit-order-sale" class="form-input num" value="${order.total_sale}" autocomplete="off" />
            </div>
            <div class="form-group">
              <label class="form-label" for="edit-order-paid">المدفوع</label>
              <input type="text" inputmode="decimal" id="edit-order-paid" class="form-input num" value="${order.paid}" autocomplete="off" />
            </div>
          </div>

          <div class="preview-box" style="margin-top:4px;">
            <div class="preview-item">
              <div class="preview-label">الربح المحسوب</div>
              <div class="preview-value num" id="edit-prev-profit" style="color:var(--success);">${formatMoney(order.profit)}</div>
            </div>
            <div class="preview-item">
              <div class="preview-label">المدفوع</div>
              <div class="preview-value num" id="edit-prev-paid" style="color:var(--primary);">${formatMoney(order.paid)}</div>
            </div>
            <div class="preview-item ${order.remaining > 0 ? 'debt-highlight' : ''}" id="edit-prev-rem-card">
              <div class="preview-label">المتبقي الجديد</div>
              <div class="preview-value num" id="edit-prev-remaining" style="color:${order.remaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(order.remaining)}</div>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="edit-order-notes">ملاحظات الطلب</label>
            <input type="text" id="edit-order-notes" class="form-input" value="${escapeHtml(order.notes)}" placeholder="تفاصيل مختصرة عن الطلب..." autocomplete="off" />
          </div>

          <div class="form-group">
            <label class="form-label">
              <span>📷 صورة الطلب</span>
              <span class="form-hint">اضغط للاستبدال أو اسحب وأفلت أو الصق بـ Ctrl+V</span>
            </label>
            <div id="edit-order-dropzone" class="dropzone" tabindex="0" style="padding:12px;">
              <input type="file" id="edit-order-photo-input" accept="image/*" style="display:none;" />
              <div style="font-size:14px; font-weight:700; color:var(--text-secondary);">اضغط لاختيار صورة جديدة أو اسحبها هنا</div>
              <div id="edit-order-photo-wrap" class="dropzone-preview" style="${currentPhotoPath ? '' : 'display:none;'}">
                <img id="edit-order-photo-img" src="${escapeHtml(currentPhotoPath)}" alt="معاينة صورة الطلب" style="max-height:150px;" />
                <div style="margin-top:8px;">
                  <button type="button" id="edit-order-remove-photo" class="btn btn-danger btn-sm">إزالة الصورة</button>
                </div>
              </div>
            </div>
          </div>

          <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:16px;">
            <button type="button" class="btn btn-secondary" data-close-modal>إلغاء</button>
            <button type="button" id="edit-order-save-btn" class="btn btn-primary">💾 حفظ التعديلات وتحديث الفاتورة</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const clientSelect = root.querySelector('#edit-order-client') as HTMLSelectElement;
  const dateInput = root.querySelector('#edit-order-date') as HTMLInputElement;
  const costInput = root.querySelector('#edit-order-cost') as HTMLInputElement;
  const saleInput = root.querySelector('#edit-order-sale') as HTMLInputElement;
  const paidInput = root.querySelector('#edit-order-paid') as HTMLInputElement;
  const notesInput = root.querySelector('#edit-order-notes') as HTMLInputElement;

  const prevProfit = root.querySelector('#edit-prev-profit') as HTMLElement;
  const prevPaid = root.querySelector('#edit-prev-paid') as HTMLElement;
  const prevRem = root.querySelector('#edit-prev-remaining') as HTMLElement;
  const prevRemCard = root.querySelector('#edit-prev-rem-card') as HTMLElement;

  const dropzone = root.querySelector('#edit-order-dropzone') as HTMLElement;
  const fileInput = root.querySelector('#edit-order-photo-input') as HTMLInputElement;
  const photoWrap = root.querySelector('#edit-order-photo-wrap') as HTMLElement;
  const photoImg = root.querySelector('#edit-order-photo-img') as HTMLImageElement;

  const updatePreview = () => {
    const costParsed = parseNumberInput(costInput.value);
    const saleParsed = parseNumberInput(saleInput.value);
    const paidParsed = parseNumberInput(paidInput.value);
    const cost = Number.isFinite(costParsed) && costParsed >= 0 ? costParsed : 0;
    const sale = Number.isFinite(saleParsed) && saleParsed >= 0 ? saleParsed : 0;
    const paid =
      paidInput.value.trim() === ''
        ? 0
        : Math.max(0, Math.min(sale, Number.isFinite(paidParsed) ? paidParsed : 0));
    const remaining = Math.max(0, Number((sale - paid).toFixed(2)));
    const profit = Number((sale - cost).toFixed(2));

    prevProfit.textContent = formatMoney(profit);
    prevProfit.style.color = profit >= 0 ? 'var(--success)' : 'var(--danger)';
    prevPaid.textContent = formatMoney(paid);
    prevRem.textContent = formatMoney(remaining);
    prevRem.style.color = remaining > 0 ? 'var(--danger)' : 'var(--success)';
    prevRemCard.classList.toggle('debt-highlight', remaining > 0);
  };

  costInput.addEventListener('input', updatePreview);
  saleInput.addEventListener('input', updatePreview);
  paidInput.addEventListener('input', updatePreview);
  updatePreview();

  if (order.needsCost) {
    setTimeout(() => {
      costInput.focus();
      costInput.select();
    }, 30);
  }

  const handleImageFile = async (file: File) => {
    try {
      const compressed = await compressImageFile(file);
      currentPhotoPath = compressed;
      photoImg.src = compressed;
      photoWrap.style.display = 'inline-block';
      soundEngine.click();
      showToast('تم تحديث صورة الطلب بنجاح', 'success');
    } catch {
      soundEngine.warning();
      showToast('تعذر معالجة الصورة المختارة', 'danger');
    }
  };

  dropzone.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).id === 'edit-order-remove-photo') return;
    fileInput.click();
  });

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void handleImageFile(file);
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void handleImageFile(file);
    }
  });

  root.querySelector('#edit-order-remove-photo')?.addEventListener('click', (e) => {
    e.stopPropagation();
    currentPhotoPath = '';
    photoImg.src = '';
    photoWrap.style.display = 'none';
    fileInput.value = '';
    soundEngine.click();
  });

  const onPaste = (e: ClipboardEvent) => {
    if (!document.getElementById('edit-order-modal-form')) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          void handleImageFile(file);
          break;
        }
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };

  window.addEventListener('paste', onPaste);
  window.addEventListener('keydown', onKeyDown);
  activeModalCleanup = () => {
    window.removeEventListener('paste', onPaste);
    window.removeEventListener('keydown', onKeyDown);
  };

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  const handleSave = () => {
    const clientId = clientSelect.value;
    if (!clientId) {
      soundEngine.warning();
      showToast('يرجى اختيار العميل', 'danger');
      clientSelect.focus();
      return;
    }

    const costRaw = costInput.value.trim();
    const costVal = costRaw === '' ? 0 : parseNumberInput(costRaw);
    if (!Number.isFinite(costVal) || costVal < 0) {
      soundEngine.warning();
      showToast('يرجى إدخال قيمة التكلفة بشكل صحيح', 'danger');
      costInput.focus();
      return;
    }

    const saleVal = parseNumberInput(saleInput.value);
    if (!Number.isFinite(saleVal) || saleVal <= 0) {
      soundEngine.warning();
      showToast('يرجى إدخال قيمة المبيع كامل أكبر من صفر', 'danger');
      saleInput.focus();
      return;
    }

    const paidRaw = paidInput.value.trim();
    const paidVal = paidRaw === '' ? 0 : parseNumberInput(paidRaw);
    if (!Number.isFinite(paidVal) || paidVal < 0) {
      soundEngine.warning();
      showToast('يرجى إدخال قيمة المدفوع بشكل صحيح', 'danger');
      paidInput.focus();
      return;
    }

    const res = store.updateOrder({
      id: order.id,
      client_id: clientId,
      order_date: dateInput.value || order.order_date || todayISO(),
      cost: costVal,
      total_sale: saleVal,
      paid: paidVal,
      photo_path: currentPhotoPath,
      notes: notesInput.value,
    });

    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ تعديلات الطلب', 'danger');
      return;
    }

    soundEngine.save();
    showToast(`تم تحديث الطلب ${order.id} والفاتورة ${order.invoice_id} بنجاح`, 'success');
    closeModal();
    onSuccess?.();
  };

  root.querySelector('#edit-order-save-btn')?.addEventListener('click', handleSave);
  [costInput, saleInput, paidInput, dateInput, notesInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSave();
      }
    });
  });
}

export function openSupplierPaymentModal(
  bill: SupplierBill,
  paidBy: string,
  onSuccess?: () => void
): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  closeModal();
  soundEngine.click();

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog" onclick="event.stopPropagation()">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title">تسجيل دفعة لمورد — <span class="code-id">${escapeHtml(bill.id)}</span></h3>
            <p class="card-subtitle">المورد: <strong>${escapeHtml(bill.supplier_name)}</strong> (<span class="code-id">${escapeHtml(bill.supplier_id)}</span>) | التاريخ: <span class="num">${escapeHtml(bill.bill_date)}</span></p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        <div class="preview-box" style="margin-top:0;">
          <div class="preview-item">
            <div class="preview-label">إجمالي الفاتورة</div>
            <div class="preview-value num">${formatMoney(bill.total_amount)}</div>
          </div>
          <div class="preview-item">
            <div class="preview-label">المدفوع سابقاً</div>
            <div class="preview-value num" style="color:var(--success);">${formatMoney(bill.paid_amount)}</div>
          </div>
          <div class="preview-item debt-highlight">
            <div class="preview-label">المتبقي للمورد</div>
            <div class="preview-value num" style="color:var(--danger);">${formatMoney(bill.remaining_amount)}</div>
          </div>
        </div>

        <div id="supplier-pay-modal-form">
          <div class="form-group">
            <label class="form-label">
              <span>مبلغ الدفعة الآن</span>
              <button type="button" id="sup-pay-full-quick" class="btn btn-secondary btn-sm">سداد كامل المتبقي (${formatMoney(bill.remaining_amount)})</button>
            </label>
            <input type="text" inputmode="decimal" id="sup-pay-amount-input" class="form-input num" value="${bill.remaining_amount}" autocomplete="off" />
          </div>
          <div class="form-group">
            <label class="form-label">ملاحظة الدفعة (اختياري)</label>
            <input type="text" id="sup-pay-notes-input" class="form-input" placeholder="مثال: نقدي / تحويل / دفعة جزئية" autocomplete="off" />
          </div>
          <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:18px;">
            <button type="button" class="btn btn-secondary" data-close-modal>إلغاء</button>
            <button type="button" id="sup-pay-submit-btn" class="btn btn-success">تأكيد الدفعة وتحديث الرصيد</button>
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  const amountInput = root.querySelector('#sup-pay-amount-input') as HTMLInputElement;
  const notesInput = root.querySelector('#sup-pay-notes-input') as HTMLInputElement;

  root.querySelector('#sup-pay-full-quick')?.addEventListener('click', () => {
    soundEngine.click();
    amountInput.value = String(bill.remaining_amount);
    amountInput.focus();
  });

  const handleSubmit = () => {
    const amount = parseNumberInput(amountInput.value);
    const res = store.recordSupplierBillPayment({
      bill_id: bill.id,
      amount,
      paid_by: paidBy,
      notes: notesInput.value,
    });
    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر تسجيل الدفعة للمورد', 'danger');
      return;
    }
    soundEngine.payment();
    const isCleared = res.bill && res.bill.remaining_amount === 0;
    showToast(
      isCleared
        ? `تم سداد كامل فاتورة المورد ${bill.id} — عادت الحالة إلى مسددة`
        : `تم تسجيل دفعة بمبلغ ${formatMoney(amount)} لفاتورة المورد ${bill.id}`,
      'success'
    );
    closeModal();
    onSuccess?.();
  };

  root.querySelector('#sup-pay-submit-btn')?.addEventListener('click', handleSubmit);
  [amountInput, notesInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSubmit();
      }
    });
  });
}

export function openEditSupplierModal(supplier: Supplier, onSuccess?: () => void): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  closeModal();
  soundEngine.click();

  const clients = store.getSnapshot().clients;

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog" onclick="event.stopPropagation()">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title">✏️ تعديل بيانات المورد <span class="code-id">${escapeHtml(supplier.id)}</span></h3>
            <p class="card-subtitle">تحديث الاسم أو الهاتف أو ربطه بعميل حالي (اختياري)</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        <div class="form-group">
          <label class="form-label" for="edit-sup-client">ربط بعميل حالي (اختياري)</label>
          <select id="edit-sup-client" class="form-select">
            <option value="">— بدون ربط بعميل —</option>
            ${clients
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.id)}" ${supplier.linked_client_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)})${c.phone ? ` — ${escapeHtml(c.phone)}` : ''}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="form-group">
          <label class="form-label" for="edit-sup-name">اسم المورد *</label>
          <input type="text" id="edit-sup-name" class="form-input" value="${escapeHtml(supplier.name)}" autocomplete="off" />
        </div>

        <div class="form-group">
          <label class="form-label" for="edit-sup-phone">رقم الهاتف (اختياري)</label>
          <input type="text" id="edit-sup-phone" class="form-input num" value="${escapeHtml(supplier.phone)}" autocomplete="off" />
        </div>

        <div class="form-group">
          <label class="form-label" for="edit-sup-notes">ملاحظات (اختياري)</label>
          <input type="text" id="edit-sup-notes" class="form-input" value="${escapeHtml(supplier.notes)}" autocomplete="off" />
        </div>

        <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:18px;">
          <button type="button" class="btn btn-secondary" data-close-modal>إلغاء</button>
          <button type="button" id="edit-sup-save-btn" class="btn btn-primary">💾 حفظ التعديلات</button>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  const clientSelect = root.querySelector('#edit-sup-client') as HTMLSelectElement;
  const nameInput = root.querySelector('#edit-sup-name') as HTMLInputElement;
  const phoneInput = root.querySelector('#edit-sup-phone') as HTMLInputElement;
  const notesInput = root.querySelector('#edit-sup-notes') as HTMLInputElement;

  clientSelect.addEventListener('change', () => {
    const cid = clientSelect.value;
    if (!cid) return;
    const found = store.getSnapshot().clients.find((c) => c.id === cid);
    if (found) {
      if (!nameInput.value.trim()) nameInput.value = found.name;
      if (!phoneInput.value.trim() && found.phone) phoneInput.value = found.phone;
    }
  });

  const handleSave = () => {
    const res = store.updateSupplier({
      id: supplier.id,
      name: nameInput.value,
      phone: phoneInput.value,
      linked_client_id: clientSelect.value || null,
      notes: notesInput.value,
    });
    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر تحديث بيانات المورد', 'danger');
      return;
    }
    soundEngine.save();
    showToast(`تم تحديث بيانات المورد ${supplier.id} بنجاح`, 'success');
    closeModal();
    onSuccess?.();
  };

  root.querySelector('#edit-sup-save-btn')?.addEventListener('click', handleSave);
  [nameInput, phoneInput, notesInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSave();
      }
    });
  });
}

export function openEditSupplierBillModal(bill: SupplierBill, onSuccess?: () => void): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  closeModal();
  soundEngine.click();

  const suppliers = store.getSnapshot().suppliers || [];

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog" onclick="event.stopPropagation()">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title">✏️ تعديل فاتورة المورد <span class="code-id">${escapeHtml(bill.id)}</span></h3>
            <p class="card-subtitle">تعديل المبلغ الإجمالي أو المدفوع أو التاريخ — يُعاد حساب المتبقي تلقائياً</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="edit-sb-supplier">المورد *</label>
            <select id="edit-sb-supplier" class="form-select">
              ${suppliers
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s.id)}" ${s.id === bill.supplier_id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.id)})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="edit-sb-date">تاريخ الفاتورة</label>
            <input type="date" id="edit-sb-date" class="form-input num" value="${escapeHtml(bill.bill_date)}" />
          </div>
        </div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="edit-sb-total">إجمالي الفاتورة *</label>
            <input type="text" inputmode="decimal" id="edit-sb-total" class="form-input num" value="${bill.total_amount}" autocomplete="off" />
          </div>
          <div class="form-group">
            <label class="form-label" for="edit-sb-paid">المبلغ المدفوع</label>
            <input type="text" inputmode="decimal" id="edit-sb-paid" class="form-input num" value="${bill.paid_amount}" autocomplete="off" />
          </div>
        </div>

        <div class="preview-box" style="margin-top:0; margin-bottom:14px;">
          <div class="preview-item" id="edit-sb-rem-box">
            <div class="preview-label">المتبقي المستحق للمورد</div>
            <div class="preview-value num" id="edit-sb-rem-val">${formatMoney(bill.remaining_amount)}</div>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="edit-sb-notes">ملاحظات (اختياري)</label>
          <input type="text" id="edit-sb-notes" class="form-input" value="${escapeHtml(bill.notes)}" autocomplete="off" />
        </div>

        <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:18px;">
          <button type="button" class="btn btn-secondary" data-close-modal>إلغاء</button>
          <button type="button" id="edit-sb-save-btn" class="btn btn-primary">💾 حفظ التعديلات</button>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  const supplierSelect = root.querySelector('#edit-sb-supplier') as HTMLSelectElement;
  const dateInput = root.querySelector('#edit-sb-date') as HTMLInputElement;
  const totalInput = root.querySelector('#edit-sb-total') as HTMLInputElement;
  const paidInput = root.querySelector('#edit-sb-paid') as HTMLInputElement;
  const notesInput = root.querySelector('#edit-sb-notes') as HTMLInputElement;
  const remBox = root.querySelector('#edit-sb-rem-box') as HTMLElement;
  const remVal = root.querySelector('#edit-sb-rem-val') as HTMLElement;

  const updatePreview = () => {
    const t = parseNumberInput(totalInput.value);
    const p = paidInput.value.trim() === '' ? 0 : parseNumberInput(paidInput.value);
    const total = Number.isFinite(t) && t > 0 ? t : 0;
    const paid = Number.isFinite(p) && p >= 0 ? Math.min(total, p) : 0;
    const rem = Math.max(0, Number((total - paid).toFixed(2)));
    remVal.textContent = formatMoney(rem);
    remVal.style.color = rem > 0 ? 'var(--danger)' : 'var(--success)';
    remBox.classList.toggle('debt-highlight', rem > 0);
  };
  updatePreview();
  totalInput.addEventListener('input', updatePreview);
  paidInput.addEventListener('input', updatePreview);

  const handleSave = () => {
    const total = parseNumberInput(totalInput.value);
    const paidRaw = paidInput.value.trim();
    const paid = paidRaw === '' ? 0 : parseNumberInput(paidRaw);
    const res = store.updateSupplierBill({
      id: bill.id,
      supplier_id: supplierSelect.value,
      bill_date: dateInput.value || bill.bill_date || todayISO(),
      total_amount: total,
      paid_amount: paid,
      notes: notesInput.value,
    });
    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ تعديلات الفاتورة', 'danger');
      return;
    }
    soundEngine.save();
    showToast(`تم تحديث فاتورة المورد ${bill.id} بنجاح`, 'success');
    closeModal();
    onSuccess?.();
  };

  root.querySelector('#edit-sb-save-btn')?.addEventListener('click', handleSave);
  [totalInput, paidInput, dateInput, notesInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSave();
      }
    });
  });
}

export function openEditEmployeeModal(emp: Employee, onSuccess?: () => void): void {
  const root = document.getElementById('modal-root');
  if (!root) return;
  soundEngine.click();

  const isPrimaryAdmin = emp.id === 'EMP-01';

  root.innerHTML = `
    <div class="modal-backdrop" data-close-modal>
      <div class="modal-dialog" onclick="event.stopPropagation()">
        <div class="card-header" style="margin-bottom:14px;">
          <div>
            <h3 class="card-title">✏️ تعديل بيانات الموظف — <span class="code-id">${escapeHtml(emp.id)}</span></h3>
            <p class="card-subtitle">تعديل الاسم أو رمز الدخول PIN أو الصلاحية أو حالة الحساب (ينعكس فوراً على الخادم)</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-close-modal>✕</button>
        </div>

        <div id="edit-emp-form">
          <div class="form-group">
            <label class="form-label" for="edit-emp-name">اسم الموظف *</label>
            <input type="text" id="edit-emp-name" class="form-input" value="${escapeHtml(emp.name)}" autocomplete="off" />
          </div>

          <div class="form-group">
            <label class="form-label" for="edit-emp-pin">رمز الدخول السريع (PIN) *</label>
            <input type="text" inputmode="numeric" id="edit-emp-pin" class="form-input num" value="${escapeHtml(emp.pin_code)}" maxlength="8" autocomplete="off" />
            <div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">
              عند تغيير رمز PIN سيتم تسجيل خروج الموظف تلقائياً لمطالبته بالرمز الجديد.
            </div>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="edit-emp-role">الصلاحية (الدور)</label>
              <select id="edit-emp-role" class="form-select" ${isPrimaryAdmin ? 'disabled' : ''}>
                <option value="employee" ${emp.role === 'employee' ? 'selected' : ''}>موظف إدخال</option>
                <option value="admin" ${emp.role === 'admin' ? 'selected' : ''}>مدير</option>
              </select>
              ${isPrimaryAdmin ? '<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">الحساب الرئيسي يبقى بصلاحية مدير</div>' : ''}
            </div>

            <div class="form-group">
              <label class="form-label" for="edit-emp-active">حالة الحساب</label>
              <select id="edit-emp-active" class="form-select" ${isPrimaryAdmin ? 'disabled' : ''}>
                <option value="true" ${emp.is_active ? 'selected' : ''}>نشط — مسموح بالدخول</option>
                <option value="false" ${!emp.is_active ? 'selected' : ''}>موقوف — ممنوع من الدخول</option>
              </select>
              ${isPrimaryAdmin ? '<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">الحساب الرئيسي نشط دائماً</div>' : ''}
            </div>
          </div>

          <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:18px;">
            <button type="button" class="btn btn-secondary" data-close-modal>إلغاء</button>
            <button type="button" id="edit-emp-save-btn" class="btn btn-primary">💾 حفظ التعديلات</button>
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => closeModal());
  });

  const nameInput = root.querySelector('#edit-emp-name') as HTMLInputElement;
  const pinInput = root.querySelector('#edit-emp-pin') as HTMLInputElement;
  const roleSelect = root.querySelector('#edit-emp-role') as HTMLSelectElement;
  const activeSelect = root.querySelector('#edit-emp-active') as HTMLSelectElement;

  nameInput.focus();
  nameInput.select();

  const handleSave = () => {
    const name = nameInput.value.trim();
    const pin = normalizeDigits(pinInput.value).trim();
    const role = (isPrimaryAdmin ? 'admin' : roleSelect.value) as EmployeeRole;
    const isActive = isPrimaryAdmin ? true : activeSelect.value === 'true';

    if (!name) {
      soundEngine.warning();
      showToast('يرجى إدخال اسم الموظف', 'danger');
      nameInput.focus();
      return;
    }
    if (!pin) {
      soundEngine.warning();
      showToast('يرجى إدخال رمز الدخول PIN', 'danger');
      pinInput.focus();
      return;
    }

    const res = store.updateEmployee({
      id: emp.id,
      name,
      pin_code: pin,
      role,
      is_active: isActive,
    });

    if (!res.ok) {
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ تعديلات الموظف', 'danger');
      return;
    }

    soundEngine.save();
    showToast(`تم تحديث بيانات الموظف ${name} (${emp.id}) بنجاح`, 'success');
    closeModal();
    onSuccess?.();
  };

  root.querySelector('#edit-emp-save-btn')?.addEventListener('click', handleSave);
  [nameInput, pinInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleSave();
      }
    });
  });
}
