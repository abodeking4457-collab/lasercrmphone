import { AdminSyncMode, Employee, EmployeeTab } from '../types';
import { store } from '../store';
import { toWsUrl, validateServerUrl } from '../network';
import { soundEngine } from '../audio';
import { escapeHtml, formatDateTimeAr, formatMoney, normalizeDigits, todayISO } from '../utils';
import { renderAddOrderView } from './tabAddOrder';
import { renderAddClientView } from './tabAddClient';
import { renderEmployeeRecordsView } from './tabEmployeeRecords';
import { renderEmployeePricingView } from './tabPricing';
import { renderEmployeeSuppliersDueView } from './tabSuppliers';
import { showToast } from './modals';

export interface EmployeeAppState {
  loggedInEmployee: Employee | null;
  activeTab: EmployeeTab;
  preselectedClientId: string | null;
}

let draftEmployeeServerUrl: string | null = null;
let selectedEmployeeIdDraft = '';

export function renderEmployeeApp(
  container: HTMLElement,
  state: EmployeeAppState,
  onStateChange: () => void
): void {
  const db = store.getSnapshot();

  // Safety guard: if the currently logged-in employee was deleted or deactivated in the synced DB, force logout immediately
  if (state.loggedInEmployee) {
    const syncedEmp = db.employees.find((e) => e.id === state.loggedInEmployee?.id);
    if (!syncedEmp || !syncedEmp.is_active) {
      state.loggedInEmployee = null;
      store.logoutEmployee();
      soundEngine.warning();
      showToast(
        !syncedEmp
          ? 'تم حذف حسابك من قبل الإدارة وتم تسجيل خروجك فوراً'
          : 'تم إيقاف حسابك من قبل الإدارة وتم تسجيل خروجك فوراً',
        'danger'
      );
    } else if (
      syncedEmp.name !== state.loggedInEmployee.name ||
      syncedEmp.role !== state.loggedInEmployee.role
    ) {
      state.loggedInEmployee = {
        ...state.loggedInEmployee,
        name: syncedEmp.name,
        role: syncedEmp.role,
      };
    }
  }

  if (!state.loggedInEmployee) {
    const activeMode: AdminSyncMode = store.employeeSyncMode;
    const isRemoteMode = activeMode === 'remote';
    const storedUrl = isRemoteMode ? store.employeeRemoteUrl : store.employeeLocalUrl;
    const currentInputUrl = draftEmployeeServerUrl !== null ? draftEmployeeServerUrl : storedUrl;
    const urlCheck = validateServerUrl(currentInputUrl);
    const matchesVerifiedServer =
      store.loginServerStatus === 'online' &&
      urlCheck.ok &&
      Boolean(urlCheck.url) &&
      urlCheck.url === store.verifiedEmployeeServerUrl;

    const activeEmployees = matchesVerifiedServer
      ? store.publicEmployees.filter((e) => e.is_active)
      : [];
    const defaultEmp =
      activeEmployees.find((e) => e.id === selectedEmployeeIdDraft) ||
      activeEmployees.find((e) => e.id === 'EMP-02') ||
      activeEmployees[0];

    const isCloudVerified = /^https:\/\//i.test(store.verifiedEmployeeServerUrl);

    const serverBannerHtml = matchesVerifiedServer
      ? `
        <div id="emp-server-banner" style="background:var(--success-soft); border:1px solid #a7f3d0; border-radius:10px; padding:12px 14px; font-size:14px; color:var(--success); margin-bottom:14px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <span><strong>● ${isCloudVerified ? '☁️ متصل بالخادم السحابي (عن بُعد)' : '🖥️ متصل بالخادم المحلي (LAN)'}</strong> — تم جلب قائمة الموظفين النشطين (<span class="num">${activeEmployees.length}</span>)</span>
          </div>
          <div style="margin-top:4px; font-size:12.5px; color:var(--text-secondary);">
            رابط المزامنة الفورية: <span class="code-id" style="direction:ltr; display:inline-block;">${escapeHtml(toWsUrl(store.verifiedEmployeeServerUrl, 'role=employee').split('?')[0])}</span>
          </div>
        </div>
      `
      : store.loginServerStatus === 'checking'
      ? `
        <div id="emp-server-banner" style="background:var(--primary-soft); border:1px solid #bfdbfe; border-radius:10px; padding:12px 14px; font-size:14px; color:var(--primary); margin-bottom:14px;">
          <div><strong>⏳ ${isRemoteMode ? 'جاري الاتصال بالخادم السحابي...' : 'جاري فحص الاتصال بالخادم المحلي...'}</strong></div>
          ${
            isRemoteMode
              ? '<div style="margin-top:4px; font-size:12.5px;">قد يستغرق الاتصال الأول بالخادم السحابي بضع ثوانٍ عند إيقاظه من السكون، يرجى الانتظار...</div>'
              : ''
          }
        </div>
      `
      : !currentInputUrl.trim() && isRemoteMode
      ? `
        <div id="emp-server-banner" style="background:var(--primary-soft); border:1px solid #bfdbfe; border-radius:10px; padding:12px 14px; font-size:13.5px; color:var(--primary); margin-bottom:14px;">
          <div><strong>☁️ الوضع السحابي عن بُعد (النظام الحديث)</strong></div>
          <div style="margin-top:4px; line-height:1.6;">
            الصق رابط الخادم السحابي الذي يبدأ بـ <span class="code-id" style="direction:ltr;">https://</span> (مثال: <span class="code-id" style="direction:ltr;">https://your-server.koyeb.app</span>) ثم اضغط <strong>"فحص الاتصال"</strong> لجلب قائمة الموظفين والدخول.
          </div>
        </div>
      `
      : `
        <div id="emp-server-banner" style="background:var(--danger-bg); border:1px solid var(--danger-border); border-radius:10px; padding:12px 14px; font-size:14px; color:var(--danger); margin-bottom:14px;">
          <div><strong>● غير متصل بالخادم</strong></div>
          <div style="margin-top:4px; font-size:13px;">${escapeHtml(
            store.loginServerError ||
              (!urlCheck.ok && urlCheck.error
                ? urlCheck.error
                : 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت ثم اضغط "فحص الاتصال"')
          )}</div>
        </div>
      `;

    const canSubmitLogin = matchesVerifiedServer && activeEmployees.length > 0;

    container.innerHTML = `
      <main class="main-content">
        <div class="login-shell card">
          <div class="card-header">
            <div>
              <h2 class="card-title">🧑‍💻 تطبيق الموظف — تسجيل الدخول والمزامنة</h2>
              <p class="card-subtitle">يدعم الاتصال بالنظام السحابي الحديث (عن بُعد) أو الشبكة المحلية (LAN) مع مزامنة فورية لحظية</p>
            </div>
            <span class="badge ${isRemoteMode ? 'badge-blue' : 'badge-gray'}">
              ${isRemoteMode ? '☁️ سحابي عن بُعد' : '🖥️ شبكة محلية'}
            </span>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:14px;">
            <button
              type="button"
              id="emp-mode-remote-btn"
              class="btn ${isRemoteMode ? 'btn-primary' : 'btn-secondary'}"
              style="justify-content:center; padding:10px 8px;"
            >
              ☁️ سحابي عن بُعد (Remote)
            </button>
            <button
              type="button"
              id="emp-mode-local-btn"
              class="btn ${!isRemoteMode ? 'btn-primary' : 'btn-secondary'}"
              style="justify-content:center; padding:10px 8px;"
            >
              🖥️ الشبكة المحلية (LAN)
            </button>
          </div>

          ${serverBannerHtml}

          <div id="emp-login-form">
            <div class="form-group">
              <label class="form-label" for="emp-server-url">
                ${isRemoteMode ? 'رابط الخادم السحابي (Remote Server URL — يبدأ بـ https://)' : 'عنوان الخادم المحلي (LAN — يبدأ بـ http://)'}
              </label>
              <div style="display:flex; gap:8px;">
                <input
                  type="text"
                  id="emp-server-url"
                  class="form-input num"
                  style="text-align:left; direction:ltr; flex:1;"
                  value="${escapeHtml(currentInputUrl)}"
                  placeholder="${isRemoteMode ? 'https://your-server.koyeb.app' : 'http://192.168.1.100:3000'}"
                  autocomplete="off"
                />
                <button type="button" id="emp-test-conn-btn" class="btn btn-secondary">🔄 فحص الاتصال</button>
              </div>
              <div style="font-size:12px; color:var(--text-secondary); margin-top:4px;">
                ${
                  isRemoteMode
                    ? 'يتم تحويل https:// تلقائياً إلى wss:// للمزامنة الفورية حتى عند إغلاق جهاز الإدارة.'
                    : 'أدخل عنوان جهاز الإدارة على نفس الشبكة المحلية (مثال: http://192.168.1.100:3000).'
                }
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="emp-select">اختر اسم الموظف</label>
              <select id="emp-select" class="form-select" ${activeEmployees.length === 0 ? 'disabled' : ''}>
                ${
                  activeEmployees.length > 0
                    ? activeEmployees
                        .map(
                          (e) =>
                            `<option value="${escapeHtml(e.id)}" ${defaultEmp && e.id === defaultEmp.id ? 'selected' : ''}>${escapeHtml(e.name)} (${escapeHtml(e.id)})</option>`
                        )
                        .join('')
                    : `<option value="">— غير متصل بالخادم — أدخل الرابط واضغط فحص الاتصال —</option>`
                }
              </select>
            </div>

            <div class="form-group">
              <label class="form-label" for="emp-pin-input">رمز الدخول السريع (PIN)</label>
              <input type="password" inputmode="numeric" id="emp-pin-input" class="form-input num" placeholder="أدخل رمز PIN" value="" autocomplete="off" ${canSubmitLogin ? '' : 'disabled'} />
            </div>

            <button type="button" id="emp-login-submit-btn" class="btn btn-primary" style="width:100%; padding:12px;" ${canSubmitLogin ? '' : 'disabled'}>دخول إلى واجهة الموظف</button>
          </div>
        </div>
      </main>
    `;

    const serverUrlInput = container.querySelector('#emp-server-url') as HTMLInputElement;
    const testConnBtn = container.querySelector('#emp-test-conn-btn') as HTMLButtonElement;
    const empSelect = container.querySelector('#emp-select') as HTMLSelectElement;
    const pinInput = container.querySelector('#emp-pin-input') as HTMLInputElement;
    const loginBtn = container.querySelector('#emp-login-submit-btn') as HTMLButtonElement;

    container.querySelector('#emp-mode-remote-btn')?.addEventListener('click', () => {
      if (store.employeeSyncMode === 'remote') return;
      soundEngine.click();
      draftEmployeeServerUrl = null;
      store.setEmployeeSyncMode('remote');
      if (store.employeeRemoteUrl) {
        void store.checkEmployeeServerConnection(store.employeeRemoteUrl);
      }
    });

    container.querySelector('#emp-mode-local-btn')?.addEventListener('click', () => {
      if (store.employeeSyncMode === 'local') return;
      soundEngine.click();
      draftEmployeeServerUrl = null;
      store.setEmployeeSyncMode('local');
      if (store.employeeLocalUrl) {
        void store.checkEmployeeServerConnection(store.employeeLocalUrl);
      }
    });

    // Update draft & invalidate silently in-place without triggering a full re-render so user never loses input focus!
    serverUrlInput.addEventListener('input', () => {
      draftEmployeeServerUrl = serverUrlInput.value;
      const check = validateServerUrl(draftEmployeeServerUrl);
      if (store.loginServerStatus === 'online' && (!check.ok || check.url !== store.verifiedEmployeeServerUrl)) {
        store.invalidateEmployeeServerConnectionSilent(
          check.ok
            ? 'تم تعديل رابط الخادم — اضغط "فحص الاتصال" للتحقق من الخادم الجديد'
            : check.error || 'رابط الخادم غير صالح'
        );
        empSelect.disabled = true;
        pinInput.disabled = true;
        loginBtn.disabled = true;
        const banner = container.querySelector('#emp-server-banner') as HTMLElement | null;
        if (banner) {
          banner.style.background = 'var(--warning-soft)';
          banner.style.borderColor = '#fcd34d';
          banner.style.color = 'var(--warning)';
          banner.innerHTML = `<div><strong>● تم تعديل رابط الخادم</strong></div><div style="margin-top:4px; font-size:13px;">اضغط "فحص الاتصال" للتحقق من الخادم الجديد وجلب قائمة الموظفين.</div>`;
        }
      }
    });

    const handleTestConnection = async () => {
      const raw = serverUrlInput.value.trim();
      draftEmployeeServerUrl = raw;
      const v = validateServerUrl(raw);
      if (!v.ok || !v.url) {
        store.invalidateEmployeeServerConnection(v.error || 'رابط الخادم غير صالح');
        soundEngine.warning();
        showToast(v.error || 'رابط الخادم غير صالح — يجب أن يبدأ بـ http:// أو https://', 'danger');
        serverUrlInput.focus();
        return;
      }

      serverUrlInput.value = v.url;
      draftEmployeeServerUrl = v.url;
      store.saveEmployeeServerUrl(v.url);
      testConnBtn.disabled = true;
      testConnBtn.textContent = '⏳ جاري الفحص...';
      const ok = await store.checkEmployeeServerConnection(v.url);
      if (ok) {
        draftEmployeeServerUrl = null;
        soundEngine.save();
        showToast(
          /^https:\/\//i.test(v.url)
            ? '✓ تم الاتصال بالخادم السحابي بنجاح وجلب قائمة الموظفين'
            : '✓ تم الاتصال بالخادم المحلي بنجاح وجلب قائمة الموظفين',
          'success'
        );
      } else {
        soundEngine.warning();
        showToast(
          store.loginServerError || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت',
          'danger'
        );
      }
    };

    testConnBtn.addEventListener('click', () => {
      void handleTestConnection();
    });

    const performLogin = async () => {
      const empId = empSelect.value;
      const pin = normalizeDigits(pinInput.value).trim();
      const rawUrl = serverUrlInput.value.trim();
      const v = validateServerUrl(rawUrl);

      if (!v.ok || !v.url) {
        store.invalidateEmployeeServerConnection(v.error || 'رابط الخادم غير صالح');
        soundEngine.warning();
        showToast(v.error || 'رابط الخادم غير صالح — يجب أن يبدأ بـ http:// أو https://', 'danger');
        serverUrlInput.focus();
        return;
      }

      if (v.url !== store.verifiedEmployeeServerUrl || store.loginServerStatus !== 'online') {
        soundEngine.warning();
        showToast('يرجى فحص الاتصال بالخادم والتأكد من نجاحه قبل تسجيل الدخول', 'danger');
        return;
      }

      if (!empId) {
        soundEngine.warning();
        showToast('يرجى الاتصال بالخادم واختيار اسم الموظف أولاً', 'danger');
        return;
      }

      if (!pin) {
        soundEngine.warning();
        showToast('يرجى إدخال رمز الدخول PIN', 'danger');
        pinInput.focus();
        return;
      }

      selectedEmployeeIdDraft = empId;
      loginBtn.disabled = true;
      loginBtn.textContent = '⏳ جاري التحقق من الخادم...';

      const res = await store.authenticateEmployee({
        serverUrl: v.url,
        employeeId: empId,
        pinCode: pin,
      });

      if (!res.ok || !res.employee) {
        loginBtn.disabled = false;
        loginBtn.textContent = 'دخول إلى واجهة الموظف';
        soundEngine.warning();
        showToast(res.error || 'تعذر الاتصال بالخادم، تأكد من الرابط أو الاتصال بالإنترنت', 'danger');
        pinInput.focus();
        pinInput.select();
        return;
      }

      draftEmployeeServerUrl = null;
      soundEngine.save();
      state.loggedInEmployee = res.employee;
      state.activeTab = 'add-order';
      state.preselectedClientId = null;
      showToast(
        /^https:\/\//i.test(v.url)
          ? `أهلاً بك ${res.employee.name} — تم تسجيل الدخول والاتصال بالسحابة بنجاح`
          : `أهلاً بك ${res.employee.name} — تم تسجيل الدخول والاتصال بالخادم`,
        'success'
      );
      onStateChange();
    };

    empSelect.addEventListener('change', () => {
      selectedEmployeeIdDraft = empSelect.value;
      pinInput.value = '';
      pinInput.focus();
    });

    loginBtn.addEventListener('click', () => {
      void performLogin();
    });

    serverUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void handleTestConnection();
      }
    });

    pinInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        void performLogin();
      }
    });

    return;
  }

  const emp = state.loggedInEmployee;
  const today = todayISO();
  const myTodayOrders = db.orders.filter((o) => o.created_by_id === emp.id && o.order_date === today);
  const myQueuedItems = db.offline_queue.filter((q) => q.employee_id === emp.id);
  const dueSupplierBills = store.getDueSupplierBills();
  const dueSuppliersTotal = dueSupplierBills.reduce((acc, b) => acc + b.remaining_amount, 0);
  const isCloudConnected = /^https:\/\//i.test(db.server_url);

  container.innerHTML = `
    <div class="global-search-bar" style="background:var(--primary-soft); border-bottom-color:#bfdbfe;">
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
        <strong>🧑‍💻 الموظف: ${escapeHtml(emp.name)} (<span class="code-id">${escapeHtml(emp.id)}</span>)</strong>
        <span style="color:var(--text-secondary); font-size:14px;">${isCloudConnected ? '☁️ السحابة:' : '🖥️ الخادم:'} <span class="code-id" style="direction:ltr; display:inline-block;">${escapeHtml(db.server_url)}</span></span>
      </div>
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
        <div id="emp-connection-status" class="sync-pill ${store.employeeOnline ? 'online' : 'offline'}" role="status" aria-live="polite">
          <span class="sync-dot"></span>
          <span>${
            store.employeeOnline
              ? isCloudConnected
                ? '☁️ متصل بالسحابة'
                : 'متصل بالخادم'
              : 'غير متصل بالخادم'
          }</span>
        </div>
        <button type="button" id="emp-logout-btn" class="btn btn-secondary btn-sm">تسجيل خروج</button>
      </div>
    </div>

    <nav class="tabs-nav" aria-label="تبويبات الموظف">
      <button type="button" class="tab-btn ${state.activeTab === 'add-order' ? 'active' : ''}" data-emp-tab="add-order">
        <span>➕</span><span>إضافة طلب</span>
      </button>
      <button type="button" class="tab-btn ${state.activeTab === 'add-client' ? 'active' : ''}" data-emp-tab="add-client">
        <span>👤</span><span>إضافة عميل</span>
      </button>
      <button type="button" class="tab-btn ${state.activeTab === 'pricing' ? 'active' : ''}" data-emp-tab="pricing">
        <span>💲</span><span>التسعير</span>
      </button>
      <button type="button" class="tab-btn ${state.activeTab === 'sales-records' ? 'active' : ''}" data-emp-tab="sales-records">
        <span>📊</span><span>المبيعات والسجل</span>
        <span class="tab-badge num">${db.orders.length}</span>
      </button>
      <button type="button" class="tab-btn ${state.activeTab === 'suppliers' ? 'active' : ''}" data-emp-tab="suppliers">
        <span>🚚</span><span>الموردين (دفعات مستحقة)</span>
        ${dueSupplierBills.length > 0 ? `<span class="tab-badge danger num">${dueSupplierBills.length}</span>` : ''}
      </button>
    </nav>

    ${
      dueSupplierBills.length > 0 && state.activeTab !== 'suppliers'
        ? `
      <div class="pending-cost-banner" style="background:var(--danger-bg); border-bottom-color:var(--danger-border);" role="status">
        <div class="pending-cost-title" style="color:var(--danger);">
          <span>🚚</span>
          <span>توجد <strong class="num">${dueSupplierBills.length}</strong> دفعة مستحقة للموردين بإجمالي <strong class="num">${formatMoney(dueSuppliersTotal)}</strong></span>
        </div>
        <div class="pending-cost-actions">
          <button type="button" class="btn btn-danger btn-sm" id="emp-open-due-suppliers-btn">عرض الموردين المستحقين</button>
        </div>
      </div>
    `
        : ''
    }

    <main class="main-content">
      <div id="emp-tab-body"></div>

      ${
        state.activeTab !== 'sales-records' && state.activeTab !== 'pricing' && state.activeTab !== 'suppliers'
          ? `
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🕒 سجل طلباتي اليوم (${myTodayOrders.length + myQueuedItems.length})</h3>
            <p class="card-subtitle">لمراجعة حالة الإرسال والمزامنة الفورية مع الخادم</p>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الحالة</th>
                <th>النوع / الرقم</th>
                <th>العميل</th>
                <th>المبلغ المدفوع / المبيع</th>
                <th>وقت الإدخال</th>
              </tr>
            </thead>
            <tbody>
              ${myQueuedItems
                .map(
                  (q) => `
                <tr class="debt-highlight">
                  <td><span class="badge badge-amber">⏳ في الانتظار - غير متصل</span></td>
                  <td><span class="code-id">${q.type === 'create_order' ? 'طلب مؤقت' : 'عميل مؤقت'}</span></td>
                  <td><strong>${escapeHtml(String(q.payload.client_name || q.payload.name || '—'))}</strong></td>
                  <td class="num">${q.type === 'create_order' ? `${formatMoney(Number(q.payload.paid || 0))} / ${formatMoney(Number(q.payload.total_sale || 0))}` : 'عميل جديد'}</td>
                  <td class="num">${formatDateTimeAr(q.created_at)}</td>
                </tr>
              `
                )
                .join('')}
              ${myTodayOrders
                .map(
                  (o) => `
                <tr>
                  <td><span class="badge badge-green">✓ تمت المزامنة</span></td>
                  <td><span class="code-id">${escapeHtml(o.id)}</span></td>
                  <td><strong>${escapeHtml(o.client_name)}</strong></td>
                  <td class="num">${formatMoney(o.paid)} / ${formatMoney(o.total_sale)}</td>
                  <td class="num">${formatDateTimeAr(o.created_at)}</td>
                </tr>
              `
                )
                .join('')}
              ${
                myTodayOrders.length === 0 && myQueuedItems.length === 0
                  ? '<tr><td colspan="5" style="text-align:center; padding:18px; color:var(--text-muted);">لم تقم بإضافة أي طلبات اليوم بعد.</td></tr>'
                  : ''
              }
            </tbody>
          </table>
        </div>
      </div>
      `
          : ''
      }
    </main>
  `;

  container.querySelectorAll('[data-emp-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = (btn as HTMLElement).dataset.empTab as EmployeeTab;
      if (tab && tab !== state.activeTab) {
        soundEngine.click();
        state.activeTab = tab;
        onStateChange();
      }
    });
  });

  container.querySelector('#emp-open-due-suppliers-btn')?.addEventListener('click', () => {
    soundEngine.click();
    state.activeTab = 'suppliers';
    onStateChange();
  });

  container.querySelector('#emp-logout-btn')?.addEventListener('click', () => {
    soundEngine.click();
    state.loggedInEmployee = null;
    store.logoutEmployee();
    onStateChange();
  });

  const body = container.querySelector('#emp-tab-body') as HTMLElement;
  if (state.activeTab === 'add-order') {
    renderAddOrderView(body, {
      preselectedClientId: state.preselectedClientId,
      createdBy: emp.name,
      createdById: emp.id,
      isEmployeeApp: true,
      onOrderSaved: () => {
        state.preselectedClientId = null;
      },
    });
  } else if (state.activeTab === 'add-client') {
    renderAddClientView(body, {
      createdBy: emp.name,
      createdById: emp.id,
      isEmployeeApp: true,
      onClientSaved: () => {},
    });
  } else if (state.activeTab === 'pricing') {
    renderEmployeePricingView(body);
  } else if (state.activeTab === 'suppliers') {
    renderEmployeeSuppliersDueView(body);
  } else {
    renderEmployeeRecordsView(body);
  }
}
