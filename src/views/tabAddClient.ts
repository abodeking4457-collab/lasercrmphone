import { ClientTier, FollowupPriority } from '../types';
import { store } from '../store';
import { soundEngine } from '../audio';
import { escapeHtml, normalizeDigits } from '../utils';
import { showToast } from './modals';

export interface AddClientContext {
  createdBy: string;
  createdById: string;
  isEmployeeApp: boolean;
  onClientSaved?: (clientId: string) => void;
  onOpenExistingClient?: (clientId: string) => void;
}

export function renderAddClientView(container: HTMLElement, ctx: AddClientContext): void {
  const nextClientId = store.getNextClientId();

  container.innerHTML = `
    <div class="card" style="max-width:860px;">
      <div class="card-header">
        <div>
          <h2 class="card-title">👤 إضافة عميل جديد</h2>
          <p class="card-subtitle">فحص فوري لمنع تكرار الأسماء قبل الحفظ — تُفرّغ الحقول تلقائياً بعد الحفظ لإضافة عميل آخر</p>
        </div>
        <div class="seq-chip">معرف العميل القادم: <span class="code-id">${escapeHtml(nextClientId)}</span></div>
      </div>

      <div id="add-client-form">
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="client-name">اسم العميل *</label>
            <input type="text" id="client-name" class="form-input" placeholder="مثال: مؤسسة الإبداع للدعاية" autocomplete="off" />
          </div>
          <div class="form-group">
            <label class="form-label" for="client-phone">رقم الهاتف / واتساب</label>
            <input type="text" id="client-phone" class="form-input num" placeholder="05xxxxxxxx" autocomplete="off" />
          </div>
        </div>

        <div id="client-dup-box" style="display:none;"></div>

        <div class="grid-2">
          <div class="form-group">
            <label class="form-label" for="client-tier">فئة العميل (محفوظة داخل بطاقة العميل)</label>
            <select id="client-tier" class="form-select">
              <option value="مفرق" selected>مفرق (افتراضي)</option>
              <option value="جملة">جملة</option>
              ${ctx.isEmployeeApp ? '' : '<option value="VIP">VIP</option>'}
            </select>
          </div>
          ${
            ctx.isEmployeeApp
              ? `<div class="form-group">
                  <label class="form-label">حالة الإرسال</label>
                  <div class="form-input" style="background:var(--surface-muted); color:var(--text-secondary);">
                    ${store.employeeOnline ? 'متصل — حفظ ومزامنة فورية' : 'غير متصل — حفظ مؤقت في قائمة الانتظار'}
                  </div>
                 </div>`
              : `<div class="form-group">
                  <label class="form-label" for="client-priority">أولوية المتابعة</label>
                  <select id="client-priority" class="form-select">
                    <option value="عادية" selected>عادية</option>
                    <option value="عالية">عالية</option>
                  </select>
                 </div>`
          }
        </div>

        <div class="form-group">
          <label class="form-label" for="client-notes">ملاحظات</label>
          <textarea id="client-notes" class="form-textarea" placeholder="تفضيلات العميل، عنوان التوصيل، أو ملاحظات التسعير..."></textarea>
        </div>

        <div style="display:flex; gap:12px; align-items:center;">
          <button type="button" id="client-submit-btn" class="btn btn-primary" style="padding:12px 24px;">
            ${ctx.isEmployeeApp && !store.employeeOnline ? '📥 إضافة إلى قائمة الانتظار' : '💾 حفظ العميل الجديد'}
          </button>
          <button type="button" id="client-reset-btn" class="btn btn-secondary">تفريغ</button>
        </div>
      </div>
    </div>
  `;

  const nameInput = container.querySelector('#client-name') as HTMLInputElement;
  const phoneInput = container.querySelector('#client-phone') as HTMLInputElement;
  const tierSelect = container.querySelector('#client-tier') as HTMLSelectElement;
  const prioritySelect = container.querySelector('#client-priority') as HTMLSelectElement | null;
  const notesInput = container.querySelector('#client-notes') as HTMLTextAreaElement;
  const dupBox = container.querySelector('#client-dup-box') as HTMLElement;
  const submitBtn = container.querySelector('#client-submit-btn') as HTMLButtonElement;
  const resetBtn = container.querySelector('#client-reset-btn') as HTMLButtonElement;

  let lastWarnedId = '';

  const checkDuplicate = () => {
    const dup = store.findDuplicateClient(nameInput.value);
    if (dup) {
      if (lastWarnedId !== dup.id) {
        soundEngine.warning();
        lastWarnedId = dup.id;
      }
      dupBox.style.display = 'block';
      dupBox.innerHTML = `
        <div class="duplicate-alert">
          <h4>⚠️ تنبيه: هذا العميل مسجل مسبقاً في قاعدة البيانات!</h4>
          <div>الاسم المسجل: <strong>${escapeHtml(dup.name)}</strong> | المعرف: <span class="code-id">${escapeHtml(dup.id)}</span> | الفئة: <strong>${escapeHtml(dup.tier)}</strong> ${dup.phone ? `| الهاتف: <span class="num">${escapeHtml(dup.phone)}</span>` : ''}</div>
          ${
            !ctx.isEmployeeApp && ctx.onOpenExistingClient
              ? `<div style="margin-top:8px;"><button type="button" id="open-dup-client-btn" class="btn btn-secondary btn-sm">فتح ملف العميل المسجل</button></div>`
              : ''
          }
        </div>
      `;
      dupBox.querySelector('#open-dup-client-btn')?.addEventListener('click', () => {
        ctx.onOpenExistingClient?.(dup.id);
      });
      submitBtn.disabled = true;
    } else {
      lastWarnedId = '';
      dupBox.style.display = 'none';
      dupBox.innerHTML = '';
      submitBtn.disabled = false;
    }
  };

  const resetFields = () => {
    nameInput.value = '';
    phoneInput.value = '';
    tierSelect.value = 'مفرق';
    if (prioritySelect) prioritySelect.value = 'عادية';
    notesInput.value = '';
    lastWarnedId = '';
    dupBox.style.display = 'none';
    dupBox.innerHTML = '';
    submitBtn.disabled = false;
  };

  nameInput.addEventListener('input', checkDuplicate);

  resetBtn.addEventListener('click', () => {
    soundEngine.click();
    resetFields();
    nameInput.focus();
  });

  const handleSaveClient = async () => {
    const trimmedName = nameInput.value.trim();
    if (!trimmedName) {
      soundEngine.warning();
      showToast('يرجى إدخال اسم العميل أولاً', 'danger');
      nameInput.focus();
      return;
    }

    submitBtn.disabled = true;
    const res = ctx.isEmployeeApp
      ? await store.createClientForEmployee({
          name: trimmedName,
          phone: normalizeDigits(phoneInput.value).trim(),
          tier: tierSelect.value as ClientTier,
          followup_priority: (prioritySelect?.value as FollowupPriority) || 'عادية',
          notes: notesInput.value,
          created_by: ctx.createdBy,
          created_by_id: ctx.createdById,
        })
      : store.createClient({
          name: trimmedName,
          phone: normalizeDigits(phoneInput.value).trim(),
          tier: tierSelect.value as ClientTier,
          followup_priority: (prioritySelect?.value as FollowupPriority) || 'عادية',
          notes: notesInput.value,
          created_by: ctx.createdBy,
          created_by_id: ctx.createdById,
          fromEmployee: false,
        });

    if (!res.ok) {
      submitBtn.disabled = false;
      soundEngine.warning();
      showToast(res.error || 'تعذر حفظ العميل', 'danger');
      checkDuplicate();
      return;
    }

    if (res.queued) {
      soundEngine.sync();
      showToast('تم حفظ العميل في قائمة الانتظار المحلية وتفريغ الحقول', 'warning');
      ctx.onClientSaved?.('');
    } else {
      soundEngine.save();
      showToast(`تم تسجيل العميل ${res.client?.name} بالمعرف ${res.client?.id}`, 'success');
      ctx.onClientSaved?.(res.client?.id || '');
    }

    // Focus the freshly re-rendered blank name input so user can immediately add another client
    const nextName = document.getElementById('client-name') as HTMLInputElement | null;
    if (nextName) nextName.focus();
  };

  submitBtn.addEventListener('click', () => {
    void handleSaveClient();
  });

  [nameInput, phoneInput].forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void handleSaveClient();
      }
    });
  });
}
