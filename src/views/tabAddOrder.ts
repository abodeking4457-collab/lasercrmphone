import { store } from '../store';
import { soundEngine } from '../audio';
import { compressImageFile, escapeHtml, formatMoney, parseNumberInput, todayISO } from '../utils';
import { showToast } from './modals';

export interface AddOrderContext {
  preselectedClientId: string | null;
  createdBy: string;
  createdById: string;
  isEmployeeApp: boolean;
  onOrderSaved?: (clientId: string) => void;
}

// Keep draft photo in module scope while typing
let pendingPhotoDataUrl = '';
let activePasteHandler: ((e: ClipboardEvent) => void) | null = null;

export function clearPendingOrderPhoto(): void {
  pendingPhotoDataUrl = '';
}

export function renderAddOrderView(container: HTMLElement, ctx: AddOrderContext): void {
  const db = store.getSnapshot();
  const nextOrderId = store.getNextOrderId();
  const nextInvoiceId = store.getNextInvoiceId();
  const clients = db.clients;

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">➕ إضافة طلب جديد</h2>
          <p class="card-subtitle">إدخال سريع ومباشر للطلب مع إرفاق الصورة وتوليد الفاتورة تلقائياً (تُفرّغ الحقول تلقائياً بعد الحفظ لإدخال الطلب التالي)</p>
        </div>
        <div class="seq-banner" style="margin:0;">
          <div class="seq-chip">رقم الطلب القادم: <span class="code-id">${escapeHtml(nextOrderId)}</span></div>
          <div class="seq-chip">الفاتورة القادمة: <span class="code-id">${escapeHtml(nextInvoiceId)}</span></div>
        </div>
      </div>

      <div id="add-order-form">
        <div class="split-layout">
          <div>
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label" for="order-client-filter">
                  <span>تصفية سريعة للعميل</span>
                  <span class="form-hint">${clients.length} عميل مسجل</span>
                </label>
                <input type="text" id="order-client-filter" class="form-input" placeholder="اكتب اسم العميل أو رقمه للتصفية..." autocomplete="off" />
              </div>
              <div class="form-group">
                <label class="form-label" for="order-client-select">اختر العميل المسجل *</label>
                <select id="order-client-select" class="form-select">
                  <option value="">— اختر العميل من القائمة —</option>
                  ${clients
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.id)}" ${ctx.preselectedClientId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)} — ${escapeHtml(c.tier)})</option>`
                    )
                    .join('')}
                </select>
              </div>
            </div>

            ${
              ctx.isEmployeeApp
                ? `
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label" for="order-sale">المبيع كامل *</label>
                <input type="text" inputmode="decimal" id="order-sale" class="form-input num" placeholder="مثال: 450" autocomplete="off" />
              </div>
              <div class="form-group">
                <label class="form-label" for="order-paid">
                  <span>المدفوع</span>
                  <span class="form-hint">اتركه فارغاً للسداد الكامل</span>
                </label>
                <input type="text" inputmode="decimal" id="order-paid" class="form-input num" placeholder="فارغ = دفع كامل" autocomplete="off" />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="order-notes">ملاحظات مختصرة (اختياري)</label>
              <input type="text" id="order-notes" class="form-input" placeholder="تفاصيل مختصرة عن الطلب أو التسليم..." autocomplete="off" />
            </div>

            <div id="order-live-preview" class="preview-box">
              <div class="preview-item">
                <div class="preview-label">المبيع كامل</div>
                <div class="preview-value num" id="prev-sale" style="color:var(--text);">0</div>
              </div>
              <div class="preview-item">
                <div class="preview-label">المبلغ المدفوع</div>
                <div class="preview-value num" id="prev-paid" style="color:var(--primary);">0</div>
              </div>
              <div class="preview-item" id="prev-rem-card">
                <div class="preview-label">المتبقي على العميل</div>
                <div class="preview-value num" id="prev-remaining">0</div>
              </div>
            </div>
            `
                : `
            <div class="grid-3">
              <div class="form-group">
                <label class="form-label" for="order-cost">كم التكلفة *</label>
                <input type="text" inputmode="decimal" id="order-cost" class="form-input num" placeholder="0" value="0" autocomplete="off" />
              </div>
              <div class="form-group">
                <label class="form-label" for="order-sale">المبيع كامل *</label>
                <input type="text" inputmode="decimal" id="order-sale" class="form-input num" placeholder="مثال: 450" autocomplete="off" />
              </div>
              <div class="form-group">
                <label class="form-label" for="order-paid">
                  <span>المدفوع</span>
                  <span class="form-hint">اتركه فارغاً للسداد الكامل</span>
                </label>
                <input type="text" inputmode="decimal" id="order-paid" class="form-input num" placeholder="فارغ = دفع كامل" autocomplete="off" />
              </div>
            </div>

            <div class="grid-2">
              <div class="form-group">
                <label class="form-label" for="order-date">تاريخ الطلب</label>
                <input type="date" id="order-date" class="form-input num" value="${todayISO()}" />
              </div>
              <div class="form-group">
                <label class="form-label" for="order-notes">ملاحظات مختصرة (اختياري)</label>
                <input type="text" id="order-notes" class="form-input" placeholder="تفاصيل مختصرة عن الطلب أو التسليم..." autocomplete="off" />
              </div>
            </div>

            <div id="order-live-preview" class="preview-box">
              <div class="preview-item">
                <div class="preview-label">الربح المتوقع</div>
                <div class="preview-value num" id="prev-profit" style="color:var(--success);">0</div>
              </div>
              <div class="preview-item">
                <div class="preview-label">المبلغ المدفوع</div>
                <div class="preview-value num" id="prev-paid" style="color:var(--primary);">0</div>
              </div>
              <div class="preview-item" id="prev-rem-card">
                <div class="preview-label">المتبقي على العميل</div>
                <div class="preview-value num" id="prev-remaining">0</div>
              </div>
            </div>
            `
            }

            <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
              <button type="button" id="order-submit-btn" class="btn btn-primary" style="padding:12px 26px; font-size:16px;">
                ${ctx.isEmployeeApp && !store.employeeOnline ? '📥 حفظ في قائمة الانتظار (غير متصل)' : '💾 حفظ الطلب وإصدار الفاتورة فوراً'}
              </button>
              <button type="button" id="order-reset-btn" class="btn btn-secondary">تفريغ الحقول</button>
            </div>
          </div>

          <div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label">
                <span>📷 إرفاق صورة الطلب</span>
                <span class="form-hint">ملف / سحب وإفلات / لصق Ctrl+V</span>
              </label>
              <div id="order-dropzone" class="dropzone" tabindex="0">
                <input type="file" id="order-photo-input" accept="image/*" style="display:none;" />
                <div style="font-size:28px; margin-bottom:6px;">🖼️</div>
                <div style="font-weight:700; margin-bottom:4px;">اضغط لاختيار صورة أو اسحبها وأفلتها هنا</div>
                <div style="font-size:13.5px; color:var(--text-muted);">يمكنك أيضاً لصق صورة مباشرة من الحافظة باستخدام <span class="code-id">Ctrl+V</span> — يتم ضغط الصورة ذكياً قبل الحفظ</div>
                <div id="order-photo-preview-wrap" class="dropzone-preview" style="${pendingPhotoDataUrl ? '' : 'display:none;'}">
                  <img id="order-photo-preview-img" src="${escapeHtml(pendingPhotoDataUrl)}" alt="معاينة صورة الطلب" />
                  <div style="margin-top:8px;">
                    <button type="button" id="order-remove-photo" class="btn btn-danger btn-sm">إزالة الصورة</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const filterInput = container.querySelector('#order-client-filter') as HTMLInputElement;
  const selectEl = container.querySelector('#order-client-select') as HTMLSelectElement;
  const costInput = container.querySelector('#order-cost') as HTMLInputElement | null;
  const saleInput = container.querySelector('#order-sale') as HTMLInputElement;
  const paidInput = container.querySelector('#order-paid') as HTMLInputElement;
  const dateInput = container.querySelector('#order-date') as HTMLInputElement | null;
  const notesInput = container.querySelector('#order-notes') as HTMLInputElement;
  const dropzone = container.querySelector('#order-dropzone') as HTMLElement;
  const fileInput = container.querySelector('#order-photo-input') as HTMLInputElement;
  const previewWrap = container.querySelector('#order-photo-preview-wrap') as HTMLElement;
  const previewImg = container.querySelector('#order-photo-preview-img') as HTMLImageElement;
  const submitBtn = container.querySelector('#order-submit-btn') as HTMLButtonElement;

  const prevProfit = container.querySelector('#prev-profit') as HTMLElement | null;
  const prevSale = container.querySelector('#prev-sale') as HTMLElement | null;
  const prevPaid = container.querySelector('#prev-paid') as HTMLElement;
  const prevRem = container.querySelector('#prev-remaining') as HTMLElement;
  const prevRemCard = container.querySelector('#prev-rem-card') as HTMLElement;

  const updatePreview = () => {
    const costParsed = costInput ? parseNumberInput(costInput.value) : 0;
    const saleParsed = parseNumberInput(saleInput.value);
    const cost = Number.isFinite(costParsed) && costParsed >= 0 ? costParsed : 0;
    const sale = Number.isFinite(saleParsed) && saleParsed >= 0 ? saleParsed : 0;
    const paidRaw = paidInput.value.trim();
    const paidParsed = parseNumberInput(paidRaw);
    const paid =
      paidRaw === ''
        ? sale
        : Math.max(0, Math.min(sale, Number.isFinite(paidParsed) ? paidParsed : 0));
    const rem = Math.max(0, Number((sale - paid).toFixed(2)));
    const profit = Number((sale - cost).toFixed(2));

    if (prevProfit) {
      prevProfit.textContent = formatMoney(profit);
      prevProfit.style.color = profit >= 0 ? 'var(--success)' : 'var(--danger)';
    }
    if (prevSale) {
      prevSale.textContent = formatMoney(sale);
    }
    prevPaid.textContent = formatMoney(paid);
    prevRem.textContent = formatMoney(rem);
    prevRem.style.color = rem > 0 ? 'var(--danger)' : 'var(--success)';
    prevRemCard.classList.toggle('debt-highlight', rem > 0);
  };

  const resetFormFields = () => {
    filterInput.value = '';
    selectEl.innerHTML =
      `<option value="">— اختر العميل من القائمة —</option>` +
      store
        .getSnapshot()
        .clients.map(
          (c) =>
            `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.id)} — ${escapeHtml(c.tier)})</option>`
        )
        .join('');
    selectEl.value = '';
    if (costInput) costInput.value = '0';
    saleInput.value = '';
    paidInput.value = '';
    if (dateInput) dateInput.value = todayISO();
    notesInput.value = '';
    pendingPhotoDataUrl = '';
    previewImg.src = '';
    previewWrap.style.display = 'none';
    fileInput.value = '';
    updatePreview();
  };

  costInput?.addEventListener('input', updatePreview);
  saleInput.addEventListener('input', updatePreview);
  paidInput.addEventListener('input', updatePreview);
  updatePreview();

  filterInput.addEventListener('input', () => {
    const q = filterInput.value.trim().toLowerCase();
    const currentVal = selectEl.value;
    const allClients = store.getSnapshot().clients;
    const filtered = allClients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
    );
    selectEl.innerHTML =
      `<option value="">— اختر العميل (${filtered.length}) —</option>` +
      filtered
        .map(
          (c) =>
            `<option value="${escapeHtml(c.id)}" ${currentVal === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.id)} — ${escapeHtml(c.tier)})</option>`
        )
        .join('');
    if (filtered.length === 1) {
      selectEl.value = filtered[0].id;
    }
  });

  const handleImageFile = async (file: File) => {
    try {
      const compressed = await compressImageFile(file);
      pendingPhotoDataUrl = compressed;
      previewImg.src = compressed;
      previewWrap.style.display = 'inline-block';
      soundEngine.click();
      showToast('تم إرفاق وضغط صورة الطلب بنجاح', 'success');
    } catch {
      soundEngine.warning();
      showToast('تعذر معالجة الصورة المختارة', 'danger');
    }
  };

  dropzone.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).id === 'order-remove-photo') return;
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

  // Replace previous clipboard listener cleanly so handlers never accumulate
  if (activePasteHandler) {
    window.removeEventListener('paste', activePasteHandler);
  }
  activePasteHandler = (e: ClipboardEvent) => {
    if (!document.getElementById('add-order-form')) {
      if (activePasteHandler) {
        window.removeEventListener('paste', activePasteHandler);
        activePasteHandler = null;
      }
      return;
    }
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
  window.addEventListener('paste', activePasteHandler);

  container.querySelector('#order-remove-photo')?.addEventListener('click', (e) => {
    e.stopPropagation();
    pendingPhotoDataUrl = '';
    previewImg.src = '';
    previewWrap.style.display = 'none';
    fileInput.value = '';
  });

  container.querySelector('#order-reset-btn')?.addEventListener('click', () => {
    soundEngine.click();
    resetFormFields();
    selectEl.focus();
  });

  const handleSaveOrder = async () => {
    const clientId = selectEl.value;
    if (!clientId) {
      soundEngine.warning();
      showToast('يرجى اختيار العميل من القائمة أولاً', 'danger');
      selectEl.focus();
      return;
    }

    let costParsed = 0;
    if (!ctx.isEmployeeApp && costInput) {
      const costRaw = costInput.value.trim();
      costParsed = costRaw === '' ? 0 : parseNumberInput(costRaw);
      if (!Number.isFinite(costParsed) || costParsed < 0) {
        soundEngine.warning();
        showToast('يرجى إدخال قيمة التكلفة بشكل صحيح', 'danger');
        costInput.focus();
        return;
      }
    }

    const saleParsed = parseNumberInput(saleInput.value);
    if (!Number.isFinite(saleParsed) || saleParsed <= 0) {
      soundEngine.warning();
      showToast('يرجى إدخال قيمة المبيع كامل أكبر من صفر', 'danger');
      saleInput.focus();
      return;
    }

    const paidRaw = paidInput.value.trim();
    let paid: number | null = null;
    if (paidRaw !== '') {
      const paidParsed = parseNumberInput(paidRaw);
      if (!Number.isFinite(paidParsed) || paidParsed < 0) {
        soundEngine.warning();
        showToast('يرجى إدخال قيمة المدفوع بشكل صحيح', 'danger');
        paidInput.focus();
        return;
      }
      paid = paidParsed;
    }

    const photoToSave = pendingPhotoDataUrl;
    const notesToSave = notesInput.value;
    const dateToSave = ctx.isEmployeeApp ? todayISO() : (dateInput?.value || todayISO());

    // Clear draft photo and preselection before store triggers re-render so the next form starts blank
    pendingPhotoDataUrl = '';
    ctx.onOrderSaved?.(clientId);
    submitBtn.disabled = true;

    const res = ctx.isEmployeeApp
      ? await store.createOrderForEmployee({
          client_id: clientId,
          order_date: dateToSave,
          total_sale: saleParsed,
          paid,
          photo_path: photoToSave,
          notes: notesToSave,
          created_by: ctx.createdBy,
          created_by_id: ctx.createdById,
        })
      : store.createOrder({
          client_id: clientId,
          order_date: dateToSave,
          cost: costParsed,
          total_sale: saleParsed,
          paid,
          photo_path: photoToSave,
          notes: notesToSave,
          created_by: ctx.createdBy,
          created_by_id: ctx.createdById,
          fromEmployee: false,
          needsCost: false,
        });

    if (!res.ok) {
      submitBtn.disabled = false;
      pendingPhotoDataUrl = photoToSave;
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ الطلب', 'danger');
      return;
    }

    if (res.queued) {
      soundEngine.sync();
      showToast('تم حفظ الطلب محلياً في قائمة الانتظار وتفريغ الحقول للطلب التالي', 'warning');
    } else if (ctx.isEmployeeApp) {
      soundEngine.save();
      showToast(`تم إرسال الطلب ${res.order?.id} للإدارة لحساب التكلفة وإصدار الفاتورة ${res.invoice?.id}`, 'success');
    } else {
      soundEngine.save();
      showToast(`تم حفظ الطلب ${res.order?.id} وإصدار الفاتورة ${res.invoice?.id} بنجاح`, 'success');
    }

    // Focus client filter on the freshly re-rendered blank form for rapid next-order entry
    const nextFilter = document.getElementById('order-client-filter') as HTMLInputElement | null;
    if (nextFilter) nextFilter.focus();
  };

  submitBtn.addEventListener('click', () => {
    void handleSaveOrder();
  });

  // Allow pressing Enter inside inputs to submit cleanly without native <form>
  [costInput, saleInput, paidInput, dateInput, notesInput]
    .filter((inp): inp is HTMLInputElement => Boolean(inp))
    .forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void handleSaveOrder();
        }
      });
    });
}
