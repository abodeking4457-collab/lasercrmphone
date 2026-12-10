import { AdminSyncMode, EmployeeRole } from '../types';
import { SQLITE_SCHEMA_TEXT, store } from '../store';
import { isElectronAdmin, toWsUrl, validateServerUrl } from '../network';
import { soundEngine } from '../audio';
import { downloadJSON, escapeHtml, formatDateTimeAr, normalizeDigits } from '../utils';
import { openConfirmModal, openEditEmployeeModal, showToast } from './modals';

let draftAdminMode: AdminSyncMode | null = null;
let draftRemoteUrl: string | null = null;

export function renderSettingsView(container: HTMLElement): void {
  const db = store.getSnapshot();
  const isDesktopAdmin = isElectronAdmin();
  const serverInfo = store.desktopServerInfo;
  const connectedEmployees = store.connectedEmployees || [];

  const activeMode: AdminSyncMode = draftAdminMode ?? store.adminSyncMode;
  const currentRemoteUrl = draftRemoteUrl ?? (store.adminRemoteUrl || '');
  const isRemoteActive = store.isAdminRemoteActive();

  const remoteStatusHtml = isRemoteActive
    ? store.adminRemoteStatus === 'online' && store.adminOnline
      ? `
        <div style="background:var(--success-soft); border:1px solid #a7f3d0; border-radius:10px; padding:12px 14px; font-size:14px; color:var(--success); margin-bottom:14px;">
          <div><strong>● الوضع السحابي عن بُعد نشط ومتصل</strong></div>
          <div style="margin-top:6px;">الموظفون المتصلون حالياً: <strong class="num">${connectedEmployees.length}</strong>${
            connectedEmployees.length > 0
              ? ` (${connectedEmployees.map((e) => escapeHtml(e.name)).join('، ')})`
              : ' (لا يوجد موظفون متصلون حالياً)'
          }</div>
          <div style="margin-top:4px;">آخر مزامنة فورية: <span class="num">${formatDateTimeAr(store.lastSyncAt)}</span></div>
          <div style="margin-top:10px; padding-top:8px; border-top:1px solid #a7f3d0;">
            <div style="font-weight:700; margin-bottom:6px;">رابط الخادم السحابي لأجهزة الموظفين (من أي مكان):</div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; background:#fff; padding:6px 10px; border-radius:8px; border:1px solid #d1fae5;">
              <span class="code-id" style="direction:ltr; word-break:break-all;">${escapeHtml(store.adminRemoteUrl)}</span>
              <button type="button" class="btn btn-secondary btn-sm" data-copy-lan-url="${escapeHtml(store.adminRemoteUrl)}">📋 نسخ</button>
            </div>
            <div style="font-size:12.5px; color:var(--text-secondary);">
              رابط WebSocket التلقائي: <span class="code-id" style="direction:ltr;">${escapeHtml(toWsUrl(store.adminRemoteUrl, 'role=admin').split('?')[0])}</span>
            </div>
            <div style="font-size:12.5px; color:var(--text-secondary); margin-top:6px;">
              ✓ يمكن للموظفين العمل وإضافة العملاء والطلبات حتى عند إغلاق تطبيق المدير، وتظهر جميع التغييرات تلقائياً فور فتح التطبيق.
            </div>
          </div>
        </div>
      `
      : store.adminRemoteStatus === 'connecting'
      ? `
        <div style="background:var(--primary-soft); border:1px solid #bfdbfe; border-radius:10px; padding:12px 14px; font-size:14px; color:var(--primary); margin-bottom:14px;">
          <div><strong>⏳ جاري الاتصال بالخادم السحابي وجلب أحدث البيانات...</strong></div>
          <div style="margin-top:4px; font-size:13px; direction:ltr; text-align:right;">${escapeHtml(store.adminRemoteUrl)}</div>
        </div>
      `
      : `
        <div style="background:var(--danger-bg); border:1px solid var(--danger-border); border-radius:10px; padding:12px 14px; font-size:14px; color:var(--danger); margin-bottom:14px;">
          <div><strong>● الخادم السحابي غير متصل حالياً</strong></div>
          <div style="margin-top:4px;">${escapeHtml(store.adminRemoteError || 'تعذر الوصول إلى الخادم السحابي — تحقق من الرابط واتصال الإنترنت.')}</div>
          <div style="margin-top:10px;">
            <button type="button" id="reconnect-remote-btn" class="btn btn-secondary btn-sm">🔄 إعادة الاتصال والمزامنة الآن</button>
          </div>
        </div>
      `
    : `
      <div style="background:var(--primary-soft); border:1px solid #bfdbfe; border-radius:10px; padding:12px 14px; font-size:13.5px; color:var(--primary); margin-bottom:14px;">
        <strong>☁️ كيف يعمل الوضع السحابي عن بُعد؟</strong>
        <div style="margin-top:4px; line-height:1.6;">
          شغّل الخادم المستقل (<span class="code-id">npm run server:start</span>) على استضافة سحابية مثل <strong>Koyeb</strong> مع قاعدة بيانات <strong>Neon PostgreSQL</strong> (أو Railway / Fly.io / VPS)، ثم الصق الرابط هنا (مثال: <span class="code-id" style="direction:ltr;">https://your-crm.koyeb.app</span>). سيستطيع الموظفون العمل من أي مكان حتى وتطبيق المدير مغلق.
        </div>
      </div>
    `;

  const lanServerStatusHtml = isDesktopAdmin
    ? serverInfo?.running && (!isRemoteActive && store.adminOnline)
      ? `
        <div style="background:var(--success-soft); border:1px solid #a7f3d0; border-radius:10px; padding:12px 14px; font-size:14px; color:var(--success); margin-bottom:14px;">
          <div><strong>● الخادم المحلي (LAN) يعمل الآن على المنفذ <span class="code-id">${serverInfo.port}</span></strong></div>
          <div style="margin-top:6px;">الموظفون المتصلون حالياً: <strong class="num">${connectedEmployees.length}</strong>${
            connectedEmployees.length > 0
              ? ` (${connectedEmployees.map((e) => escapeHtml(e.name)).join('، ')})`
              : ' (لا يوجد موظفون متصلون حالياً)'
          }</div>
          <div style="margin-top:4px;">آخر مزامنة فورية: <span class="num">${formatDateTimeAr(store.lastSyncAt)}</span></div>
          ${
            serverInfo.lanUrls.length > 0
              ? `
            <div style="margin-top:10px; padding-top:8px; border-top:1px solid #a7f3d0;">
              <div style="font-weight:700; margin-bottom:6px;">عناوين الربط لأجهزة الموظفين على الشبكة المحلية (LAN):</div>
              ${serverInfo.lanUrls
                .map(
                  (u) => `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; background:#fff; padding:6px 10px; border-radius:8px; border:1px solid #d1fae5;">
                  <span class="code-id" style="direction:ltr;">${escapeHtml(u)}</span>
                  <button type="button" class="btn btn-secondary btn-sm" data-copy-lan-url="${escapeHtml(u)}">📋 نسخ</button>
                </div>
              `
                )
                .join('')}
              <div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">
                على نفس الجهاز استخدم: <span class="code-id" style="direction:ltr;">${escapeHtml(serverInfo.localUrl)}</span>
              </div>
            </div>
          `
              : `
            <div style="margin-top:8px; font-size:13px;">
              عنوان الربط المحلي: <span class="code-id" style="direction:ltr;">${escapeHtml(serverInfo.localUrl)}</span>
            </div>
          `
          }
          <div style="margin-top:8px; font-size:12.5px; color:var(--text-secondary); word-break:break-all;">
            مسار حفظ البيانات الدائم (يبقى بعد التحديث): <span class="code-id" style="direction:ltr;">${escapeHtml(serverInfo.dbFilePath)}</span>
          </div>
        </div>
      `
      : `
        <div style="background:var(--danger-bg); border:1px solid var(--danger-border); border-radius:10px; padding:12px 14px; font-size:14px; color:var(--danger); margin-bottom:14px;">
          <div><strong>● الخادم المحلي غير متصل</strong></div>
          <div style="margin-top:4px;">${escapeHtml(serverInfo?.error || 'تعذر تشغيل الخادم المحلي على المنفذ 3000 — تأكد من عدم وجود نسخة أخرى تعمل على نفس المنفذ.')}</div>
        </div>
      `
    : `
      <div style="background:var(--success-soft); border:1px solid #a7f3d0; border-radius:10px; padding:12px 14px; font-size:14.5px; color:var(--success); margin-bottom:14px;">
        <div><strong>● الوضع المحلي (معاينة المتصفح — مزامنة محلية)</strong></div>
        <div>آخر مزامنة فورية: <span class="num">${formatDateTimeAr(store.lastSyncAt)}</span></div>
        <div>عناصر في طابور الموظف غير المتصل: <strong class="num">${db.offline_queue.length}</strong></div>
      </div>
    `;

  container.innerHTML = `
    <div class="split-layout">
      <div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">👥 إدارة حسابات الموظفين</h2>
              <p class="card-subtitle">إنشاء حسابات الدخول السريع برمز PIN لتطبيق الموظف المنفصل (إيقاف الموظف يخرجه فوراً من التطبيق)</p>
            </div>
            <div class="seq-chip">المعرف القادم: <span class="code-id">${escapeHtml(store.getNextEmployeeId())}</span></div>
          </div>

          <div id="add-emp-form" class="grid-3" style="margin-bottom:16px; align-items:end;">
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label">اسم الموظف *</label>
              <input type="text" id="emp-name" class="form-input" placeholder="مثال: عمر" autocomplete="off" />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label">رمز PIN *</label>
              <input type="text" inputmode="numeric" id="emp-pin" class="form-input num" placeholder="3333" maxlength="8" autocomplete="off" />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label">الصلاحية</label>
              <div style="display:flex; gap:8px;">
                <select id="emp-role" class="form-select">
                  <option value="employee">موظف إدخال</option>
                  <option value="admin">مدير</option>
                </select>
                <button type="button" id="add-emp-submit-btn" class="btn btn-primary">إضافة</button>
              </div>
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>المعرف</th>
                  <th>الاسم</th>
                  <th>رمز PIN</th>
                  <th>الدور</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                ${db.employees
                  .map(
                    (emp) => `
                  <tr>
                    <td><span class="code-id">${escapeHtml(emp.id)}</span></td>
                    <td><strong>${escapeHtml(emp.name)}</strong></td>
                    <td><span class="code-id">${escapeHtml(emp.pin_code)}</span></td>
                    <td><span class="badge ${emp.role === 'admin' ? 'badge-blue' : 'badge-gray'}">${emp.role === 'admin' ? 'إدارة' : 'موظف'}</span></td>
                    <td><span class="badge ${emp.is_active ? 'badge-green' : 'badge-red'}">${emp.is_active ? 'نشط' : 'موقوف'}</span></td>
                    <td>
                      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-emp="${escapeHtml(emp.id)}" title="تعديل بيانات الموظف">✏️ تعديل</button>
                        ${
                          emp.id === 'EMP-01'
                            ? '<span style="color:var(--text-muted); font-size:13px;">الحساب الرئيسي</span>'
                            : `
                              <button type="button" class="btn btn-secondary btn-sm" data-toggle-emp="${escapeHtml(emp.id)}">${emp.is_active ? 'إيقاف' : 'تفعيل'}</button>
                              <button type="button" class="btn btn-danger btn-sm" data-delete-emp="${escapeHtml(emp.id)}" title="حذف حساب الموظف نهائياً">🗑️ حذف</button>
                            `
                        }
                      </div>
                    </td>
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
              <h3 class="card-title">🗄️ هيكل قاعدة البيانات الكامل (SQLite WAL Schema)</h3>
              <p class="card-subtitle">مخطط الجداول والأعمدة المحسوبة الجاهز للتشغيل على خادم Node.js + SQLite</p>
            </div>
            <button type="button" id="copy-sql-btn" class="btn btn-secondary btn-sm">📋 نسخ كود SQL</button>
          </div>
          <pre class="sql-pre">${escapeHtml(SQLITE_SCHEMA_TEXT)}</pre>
        </div>
      </div>

      <div>
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">🌐 إعدادات الخادم والمزامنة (محلي / سحابي عن بُعد)</h3>
              <p class="card-subtitle">اختر بين الشبكة المحلية (LAN) أو الخادم السحابي للعمل عن بُعد حتى عند إغلاق تطبيق المدير</p>
            </div>
            <span class="badge ${isRemoteActive ? 'badge-blue' : 'badge-gray'}">
              ${isRemoteActive ? '☁️ الوضع السحابي' : '🖥️ الوضع المحلي'}
            </span>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">
            <button
              type="button"
              id="mode-local-btn"
              class="btn ${activeMode === 'local' ? 'btn-primary' : 'btn-secondary'}"
              style="justify-content:center; padding:10px 8px;"
            >
              🖥️ الوضع المحلي (LAN)
            </button>
            <button
              type="button"
              id="mode-remote-btn"
              class="btn ${activeMode === 'remote' ? 'btn-primary' : 'btn-secondary'}"
              style="justify-content:center; padding:10px 8px;"
            >
              ☁️ سحابي عن بُعد (Remote)
            </button>
          </div>

          ${
            activeMode === 'remote'
              ? `
            <div class="form-group">
              <label class="form-label" for="remote-server-url-input">رابط الخادم السحابي (Remote Server URL)</label>
              <input
                type="text"
                id="remote-server-url-input"
                class="form-input num"
                style="text-align:left; direction:ltr;"
                value="${escapeHtml(currentRemoteUrl)}"
                placeholder="https://laser-crm.koyeb.app"
                autocomplete="off"
              />
              <div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">
                يتم تحويل <span class="code-id">https://</span> تلقائياً إلى <span class="code-id">wss://</span> (و <span class="code-id">http://</span> إلى <span class="code-id">ws://</span>) للمزامنة الفورية.
              </div>
            </div>

            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:14px;">
              <button type="button" id="test-remote-url-btn" class="btn btn-secondary">🔍 فحص الاتصال</button>
              <button type="button" id="save-remote-mode-btn" class="btn btn-primary" style="flex:1;">💾 حفظ وتفعيل الوضع السحابي</button>
            </div>

            ${remoteStatusHtml}

            ${
              isRemoteActive
                ? `
              <div style="border-top:1px solid var(--border); padding-top:12px; display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" id="push-local-to-remote-btn" class="btn btn-secondary btn-sm">⬆️ رفع بياناتي الحالية إلى السحابة</button>
                <button type="button" id="switch-back-local-btn" class="btn btn-secondary btn-sm">↩️ العودة للوضع المحلي (LAN)</button>
              </div>
            `
                : ''
            }
          `
              : `
            <div class="form-group">
              <label class="form-label">عنوان الخادم المحلي (REST API + WebSocket)</label>
              <div style="display:flex; gap:8px;">
                <input type="text" id="server-url-input" class="form-input num" style="text-align:left;" value="${escapeHtml(db.server_url)}" />
                <button type="button" id="save-server-url-btn" class="btn btn-primary">حفظ</button>
              </div>
            </div>

            ${lanServerStatusHtml}
          `
          }
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">💾 النسخ الاحتياطي واستعادة البيانات</h3>
              <p class="card-subtitle">تصدير قاعدة البيانات كاملة (مع الصور والدفعات) كملف JSON</p>
            </div>
          </div>
          <div style="display:flex; flex-direction:column; gap:10px;">
            <button type="button" id="backup-json-btn" class="btn btn-success">📥 تحميل نسخة احتياطية (JSON)</button>
            <label class="btn btn-secondary" style="cursor:pointer;">
              📤 استعادة من ملف JSON
              <input type="file" id="restore-json-input" accept="application/json" style="display:none;" />
            </label>
            <button type="button" id="reset-seed-btn" class="btn btn-danger">🔄 تفريغ قاعدة البيانات والبدء من 0001</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const handleAddEmp = () => {
    const nameEl = container.querySelector('#emp-name') as HTMLInputElement;
    const pinEl = container.querySelector('#emp-pin') as HTMLInputElement;
    const name = nameEl.value.trim();
    const pin = normalizeDigits(pinEl.value).trim();
    const role = (container.querySelector('#emp-role') as HTMLSelectElement).value as EmployeeRole;
    if (!name) {
      soundEngine.warning();
      showToast('يرجى إدخال اسم الموظف', 'danger');
      nameEl.focus();
      return;
    }
    if (!pin) {
      soundEngine.warning();
      showToast('يرجى إدخال رمز الدخول PIN', 'danger');
      pinEl.focus();
      return;
    }
    const emp = store.addEmployee({ name, pin_code: pin, role });
    soundEngine.save();
    showToast(`تم إنشاء حساب الموظف ${emp.name} (${emp.id})`, 'success');
  };

  container.querySelector('#add-emp-submit-btn')?.addEventListener('click', handleAddEmp);
  ['#emp-name', '#emp-pin'].forEach((sel) => {
    container.querySelector(sel)?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') {
        e.preventDefault();
        handleAddEmp();
      }
    });
  });

  container.querySelectorAll('[data-edit-emp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.editEmp;
      const emp = store.getSnapshot().employees.find((e) => e.id === id);
      if (emp) {
        openEditEmployeeModal(emp);
      }
    });
  });

  container.querySelectorAll('[data-toggle-emp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.toggleEmp;
      if (id) {
        soundEngine.click();
        const res = store.toggleEmployeeActive(id);
        if (res.ok && res.employee) {
          showToast(
            res.employee.is_active
              ? `تم تفعيل حساب الموظف ${res.employee.name} (${res.employee.id})`
              : `تم إيقاف حساب الموظف ${res.employee.name} (${res.employee.id}) وإخراجه فوراً`,
            res.employee.is_active ? 'success' : 'warning'
          );
        } else if (res.error) {
          showToast(res.error, 'danger');
        }
      }
    });
  });

  container.querySelectorAll('[data-delete-emp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset.deleteEmp;
      const emp = store.getSnapshot().employees.find((e) => e.id === id);
      if (!emp) return;
      openConfirmModal({
        title: 'تأكيد حذف الموظف',
        message: `هل أنت متأكد من حذف حساب الموظف "${emp.name}" (${emp.id}) نهائياً؟`,
        detail:
          'سيتم إلغاء صلاحية الدخول فوراً وطرد الموظف إذا كان متصلاً حالياً بالخادم. ستبقى الطلبات السابقة المسجلة باسمه محفوظة في السجل.',
        confirmLabel: 'تأكيد الحذف',
        onConfirm: () => {
          const res = store.deleteEmployee(emp.id);
          if (res.ok) {
            soundEngine.warning();
            showToast(`تم حذف حساب الموظف ${emp.name} (${emp.id}) بنجاح`, 'info');
          } else {
            soundEngine.warning();
            showToast(res.error || 'تعذر حذف حساب الموظف', 'danger');
          }
        },
      });
    });
  });

  // Mode toggle buttons
  container.querySelector('#mode-local-btn')?.addEventListener('click', async () => {
    soundEngine.click();
    draftAdminMode = 'local';
    if (store.adminSyncMode === 'remote') {
      await store.setAdminRemoteConfig({ mode: 'local', remoteUrl: store.adminRemoteUrl });
      showToast('تم التبديل إلى الوضع المحلي (LAN)', 'info');
    } else {
      renderSettingsView(container);
    }
  });

  container.querySelector('#mode-remote-btn')?.addEventListener('click', () => {
    soundEngine.click();
    draftAdminMode = 'remote';
    renderSettingsView(container);
  });

  const remoteUrlInput = container.querySelector('#remote-server-url-input') as HTMLInputElement | null;
  remoteUrlInput?.addEventListener('input', () => {
    draftRemoteUrl = remoteUrlInput.value;
  });

  container.querySelector('#test-remote-url-btn')?.addEventListener('click', async () => {
    const raw = remoteUrlInput?.value.trim() || '';
    const v = validateServerUrl(raw);
    if (!v.ok || !v.url) {
      soundEngine.warning();
      showToast(v.error || 'يرجى إدخال رابط خادم سحابي صالح يبدأ بـ http:// أو https://', 'danger');
      remoteUrlInput?.focus();
      return;
    }
    const cleanUrl = v.url;
    if (remoteUrlInput) remoteUrlInput.value = cleanUrl;
    draftRemoteUrl = cleanUrl;
    const btn = container.querySelector('#test-remote-url-btn') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ جاري الفحص...';
    }
    const res = await store.testRemoteServerConnection(cleanUrl);
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🔍 فحص الاتصال';
    }
    if (res.ok) {
      soundEngine.save();
      showToast('✓ الخادم السحابي متصل وجاهز للعمل عن بُعد', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر الاتصال بالخادم السحابي، تأكد من الرابط أو الاتصال بالإنترنت', 'danger');
    }
  });

  container.querySelector('#save-remote-mode-btn')?.addEventListener('click', async () => {
    const raw = remoteUrlInput?.value.trim() || '';
    const v = validateServerUrl(raw);
    if (!v.ok || !v.url) {
      soundEngine.warning();
      showToast(v.error || 'يرجى إدخال رابط خادم سحابي صالح يبدأ بـ http:// أو https://', 'danger');
      remoteUrlInput?.focus();
      return;
    }
    const cleanUrl = v.url;
    draftAdminMode = null;
    draftRemoteUrl = null;
    const btn = container.querySelector('#save-remote-mode-btn') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ جاري الاتصال والمزامنة...';
    }
    const res = await store.setAdminRemoteConfig({ mode: 'remote', remoteUrl: cleanUrl });
    if (res.ok) {
      soundEngine.save();
      showToast('تم تفعيل الوضع السحابي وجلب أحدث البيانات بنجاح', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'تم حفظ الرابط ولكن تعذر الاتصال حالياً — سيعاد الاتصال تلقائياً', 'danger');
    }
  });

  container.querySelector('#reconnect-remote-btn')?.addEventListener('click', async () => {
    if (!store.adminRemoteUrl) return;
    soundEngine.click();
    const res = await store.connectAdminRemote(store.adminRemoteUrl);
    if (res.ok) {
      soundEngine.save();
      showToast('تمت إعادة الاتصال بالخادم السحابي ومزامنة البيانات', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'لا يزال الخادم السحابي غير متاح', 'danger');
    }
  });

  container.querySelector('#push-local-to-remote-btn')?.addEventListener('click', () => {
    openConfirmModal({
      title: 'رفع البيانات الحالية إلى الخادم السحابي',
      message: 'هل تريد استبدال بيانات الخادم السحابي ببياناتك الحالية في هذا الجهاز؟',
      detail: 'استخدم هذا الخيار عند إعداد خادم سحابي جديد لأول مرة لنقل عملائك وطلباتك الحالية إليه.',
      confirmLabel: 'تأكيد الرفع للسحابة',
      onConfirm: async () => {
        const res = await store.pushLocalDataToRemote();
        if (res.ok) {
          soundEngine.save();
          showToast('تم رفع قاعدة البيانات كاملة إلى الخادم السحابي بنجاح', 'success');
        } else {
          soundEngine.warning();
          showToast(res.error || 'تعذر رفع البيانات إلى السحابة', 'danger');
        }
      },
    });
  });

  container.querySelector('#switch-back-local-btn')?.addEventListener('click', async () => {
    soundEngine.click();
    draftAdminMode = null;
    draftRemoteUrl = null;
    await store.setAdminRemoteConfig({ mode: 'local', remoteUrl: store.adminRemoteUrl });
    showToast('تمت العودة إلى الوضع المحلي (LAN)', 'info');
  });

  container.querySelector('#save-server-url-btn')?.addEventListener('click', () => {
    const val = (container.querySelector('#server-url-input') as HTMLInputElement).value;
    const res = store.updateServerUrl(val);
    if (res.ok) {
      soundEngine.save();
      showToast('تم تحديث عنوان الخادم الشبكي', 'success');
    } else {
      soundEngine.warning();
      showToast(res.error || 'رابط الخادم غير صالح', 'danger');
    }
  });

  container.querySelector('#backup-json-btn')?.addEventListener('click', () => {
    soundEngine.save();
    downloadJSON(`laser_crm_backup_${new Date().toISOString().slice(0, 10)}.json`, store.getSnapshot());
    showToast('تم تحميل النسخة الاحتياطية بنجاح', 'success');
  });

  container.querySelector('#restore-json-input')?.addEventListener('change', (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = store.importBackup(String(reader.result || ''));
      if (res.ok) {
        soundEngine.save();
        showToast('تمت استعادة قاعدة البيانات بنجاح', 'success');
      } else {
        soundEngine.warning();
        showToast(res.error || 'فشل الاستعادة', 'danger');
      }
    };
    reader.readAsText(file);
  });

  container.querySelector('#reset-seed-btn')?.addEventListener('click', () => {
    openConfirmModal({
      title: 'تأكيد تفريغ قاعدة البيانات',
      message: 'هل أنت متأكد من حذف جميع العملاء والطلبات والفواتير وإعادة الترقيم إلى 0001؟',
      detail: 'سيتم الإبقاء على حسابات الموظفين وجدول أسعار المواد فقط.',
      confirmLabel: 'تأكيد التفريغ',
      onConfirm: () => {
        soundEngine.warning();
        store.resetToSeed();
        showToast('تم تفريغ قاعدة البيانات وإعادة الترقيم إلى 0001', 'info');
      },
    });
  });

  container.querySelectorAll('[data-copy-lan-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = (btn as HTMLElement).dataset.copyLanUrl || '';
      if (url) {
        navigator.clipboard?.writeText(url).catch(() => {});
        soundEngine.click();
        showToast(`تم نسخ عنوان الخادم: ${url}`, 'success');
      }
    });
  });

  container.querySelector('#copy-sql-btn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(SQLITE_SCHEMA_TEXT).catch(() => {});
    soundEngine.click();
    showToast('تم نسخ مخطط قاعدة البيانات SQLite WAL', 'success');
  });
}
