import { store } from '../store';
import { soundEngine } from '../audio';
import { downloadCSV, escapeHtml, formatDateTimeAr, formatMoney, todayISO } from '../utils';
import { printFinancialReport } from '../print';
import { openEditOrderModal, showToast } from './modals';

type ReportMode = 'daily' | 'monthly';

interface FinancialPeriodRow {
  period: string; // YYYY-MM-DD for daily, YYYY-MM for monthly
  ordersCount: number;
  totalSales: number;
  totalCost: number;
  totalExpenses: number;
  netProfit: number;
  totalPaid: number;
  totalRemaining: number;
}

let activeReportMode: ReportMode = 'daily';
let dailyMonthFilter = '';
let dailyDateFilter = '';
let monthlyYearFilter = '';
let monthlyMonthFilter = '';

function extractLocalDateKey(isoOrDate: string): string {
  const trimmed = String(isoOrDate || '').trim();
  if (!trimmed) return 'غير محدد';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return trimmed.slice(0, 10) || 'غير محدد';
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function buildPeriodRows(mode: ReportMode): FinancialPeriodRow[] {
  const db = store.getSnapshot();
  const map = new Map<string, FinancialPeriodRow>();

  const getOrCreate = (period: string): FinancialPeriodRow => {
    let row = map.get(period);
    if (!row) {
      row = {
        period,
        ordersCount: 0,
        totalSales: 0,
        totalCost: 0,
        totalExpenses: 0,
        netProfit: 0,
        totalPaid: 0,
        totalRemaining: 0,
      };
      map.set(period, row);
    }
    return row;
  };

  for (const o of db.orders) {
    const dateKey = extractLocalDateKey(o.order_date);
    const period = mode === 'daily' ? dateKey : dateKey.slice(0, 7);
    const row = getOrCreate(period);
    row.ordersCount += 1;
    row.totalSales += o.total_sale;
    row.totalCost += o.cost;
    row.totalPaid += o.paid;
    row.totalRemaining += o.remaining;
  }

  for (const e of db.expenses || []) {
    const dateKey = extractLocalDateKey(e.created_at);
    const period = mode === 'daily' ? dateKey : dateKey.slice(0, 7);
    const row = getOrCreate(period);
    row.totalExpenses += e.amount;
  }

  return Array.from(map.values())
    .map((r) => {
      const totalSales = round2(r.totalSales);
      const totalCost = round2(r.totalCost);
      const totalExpenses = round2(r.totalExpenses);
      const totalPaid = round2(r.totalPaid);
      const totalRemaining = round2(r.totalRemaining);
      const netProfit = round2(totalSales - totalCost - totalExpenses);
      return {
        ...r,
        totalSales,
        totalCost,
        totalExpenses,
        netProfit,
        totalPaid,
        totalRemaining,
      };
    })
    .sort((a, b) => (b.period > a.period ? 1 : b.period < a.period ? -1 : 0));
}

function sumRows(rows: FinancialPeriodRow[]): FinancialPeriodRow {
  const acc: FinancialPeriodRow = {
    period: 'الإجمالي',
    ordersCount: 0,
    totalSales: 0,
    totalCost: 0,
    totalExpenses: 0,
    netProfit: 0,
    totalPaid: 0,
    totalRemaining: 0,
  };
  for (const r of rows) {
    acc.ordersCount += r.ordersCount;
    acc.totalSales += r.totalSales;
    acc.totalCost += r.totalCost;
    acc.totalExpenses += r.totalExpenses;
    acc.totalPaid += r.totalPaid;
    acc.totalRemaining += r.totalRemaining;
  }
  acc.totalSales = round2(acc.totalSales);
  acc.totalCost = round2(acc.totalCost);
  acc.totalExpenses = round2(acc.totalExpenses);
  acc.totalPaid = round2(acc.totalPaid);
  acc.totalRemaining = round2(acc.totalRemaining);
  acc.netProfit = round2(acc.totalSales - acc.totalCost - acc.totalExpenses);
  return acc;
}

export function renderKpisView(container: HTMLElement): void {
  const db = store.getSnapshot();
  const summary = store.getFinancialSummary();
  const totalClients = db.clients.length;
  const totalOrders = db.orders.length;
  const unpaidInvoices = db.invoices.filter((i) => i.remaining_amount > 0).length;
  const employeeOrders = db.orders.filter((o) => o.created_by_id !== 'EMP-01').slice(0, 8);

  const todayKey = todayISO();
  const thisMonthKey = todayKey.slice(0, 7);

  const allDailyRows = buildPeriodRows('daily');
  const allMonthlyRows = buildPeriodRows('monthly');

  const todayStats: FinancialPeriodRow = allDailyRows.find((r) => r.period === todayKey) || {
    period: todayKey,
    ordersCount: 0,
    totalSales: 0,
    totalCost: 0,
    totalExpenses: 0,
    netProfit: 0,
    totalPaid: 0,
    totalRemaining: 0,
  };

  const thisMonthStats: FinancialPeriodRow = allMonthlyRows.find((r) => r.period === thisMonthKey) || {
    period: thisMonthKey,
    ordersCount: 0,
    totalSales: 0,
    totalCost: 0,
    totalExpenses: 0,
    netProfit: 0,
    totalPaid: 0,
    totalRemaining: 0,
  };

  // Available years for Monthly filter
  const availableYears = Array.from(
    new Set(
      allMonthlyRows
        .map((r) => r.period.slice(0, 4))
        .filter((y) => /^\d{4}$/.test(y))
    )
  ).sort((a, b) => (b > a ? 1 : -1));

  // Filter active report rows
  let filteredRows: FinancialPeriodRow[] = [];
  if (activeReportMode === 'daily') {
    filteredRows = allDailyRows.filter((r) => {
      if (dailyDateFilter && r.period !== dailyDateFilter) return false;
      if (dailyMonthFilter && !r.period.startsWith(dailyMonthFilter)) return false;
      return true;
    });
  } else {
    filteredRows = allMonthlyRows.filter((r) => {
      if (monthlyMonthFilter && r.period !== monthlyMonthFilter) return false;
      if (monthlyYearFilter && !r.period.startsWith(monthlyYearFilter)) return false;
      return true;
    });
  }

  const totals = sumRows(filteredRows);
  const profitMarginPct =
    totals.totalSales > 0 ? round2((totals.netProfit / totals.totalSales) * 100) : 0;

  const hasActiveFilter =
    activeReportMode === 'daily'
      ? Boolean(dailyMonthFilter || dailyDateFilter)
      : Boolean(monthlyYearFilter || monthlyMonthFilter);

  // Chart data: up to 8 most recent periods in chronological order
  const chartRows = filteredRows.slice(0, 8).reverse();
  const chartMax = Math.max(
    1,
    ...chartRows.map((r) => Math.max(r.totalSales, r.totalExpenses, Math.abs(r.netProfit)))
  );

  const periodColHeader = activeReportMode === 'daily' ? 'التاريخ' : 'الشهر';
  const periodUnitLabel = activeReportMode === 'daily' ? 'يوم' : 'شهر';

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">📊 المؤشرات الرئيسية (KPIs)</h2>
          <p class="card-subtitle">ملخص مالي فوري ومحدث لحظياً بعد خصم المصاريف تلقائياً من الأرباح والخزينة</p>
        </div>
      </div>

      <div class="grid-4">
        <div class="kpi-card">
          <div class="kpi-label">إجمالي العملاء / الطلبات</div>
          <div class="kpi-value num">${totalClients} <span style="font-size:15px; color:var(--text-muted); font-weight:600;">عميل</span> / ${totalOrders} <span style="font-size:15px; color:var(--text-muted); font-weight:600;">طلب</span></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">إجمالي المبيعات</div>
          <div class="kpi-value num" style="color:var(--primary);">${formatMoney(summary.totalSales)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">إجمالي التكلفة</div>
          <div class="kpi-value num" style="color:var(--text-secondary);">${formatMoney(summary.totalCost)}</div>
        </div>
        <div class="kpi-card" style="background:var(--warning-soft); border-color:#fcd34d;">
          <div class="kpi-label" style="color:var(--warning);">إجمالي المصاريف (${(db.expenses || []).length})</div>
          <div class="kpi-value num" style="color:var(--danger);">${formatMoney(summary.totalExpenses)}</div>
          <div class="kpi-sub">تُخصم تلقائياً من الأرباح والخزينة</div>
        </div>
        <div class="kpi-card" style="background:${summary.netProfit >= 0 ? 'var(--success-soft)' : 'var(--danger-bg)'}; border-color:${summary.netProfit >= 0 ? '#a7f3d0' : 'var(--danger-border)'};">
          <div class="kpi-label" style="color:${summary.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">صافي الأرباح (بعد المصاريف)</div>
          <div class="kpi-value num" style="color:${summary.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(summary.netProfit)}</div>
          <div class="kpi-sub">أرباح الطلبات (<span class="num">${formatMoney(summary.ordersProfit)}</span>) − المصاريف (<span class="num">${formatMoney(summary.totalExpenses)}</span>)</div>
        </div>
        <div class="kpi-card" style="background:var(--primary-soft); border-color:#bfdbfe;">
          <div class="kpi-label" style="color:var(--primary);">الخزينة (الصندوق الحالي)</div>
          <div class="kpi-value num" style="color:${summary.cashbox >= 0 ? 'var(--primary)' : 'var(--danger)'};">${formatMoney(summary.cashbox)}</div>
          <div class="kpi-sub">المدفوع (<span class="num">${formatMoney(summary.totalPaid)}</span>) − المصاريف (<span class="num">${formatMoney(summary.totalExpenses)}</span>)</div>
        </div>
        <div class="kpi-card ${summary.totalRemaining > 0 ? 'debt-highlight' : ''}">
          <div class="kpi-label" style="color:${summary.totalRemaining > 0 ? 'var(--danger)' : 'var(--text-muted)'};">إجمالي المتبقي (الذمم)</div>
          <div class="kpi-value num" style="color:${summary.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(summary.totalRemaining)}</div>
        </div>
        <div class="kpi-card ${unpaidInvoices > 0 ? 'debt-highlight' : ''}">
          <div class="kpi-label">الفواتير غير المسددة</div>
          <div class="kpi-value num" style="color:${unpaidInvoices > 0 ? 'var(--danger)' : 'var(--success)'};">${unpaidInvoices}</div>
        </div>
      </div>
    </div>

    <div class="card" id="financial-reports-section">
      <div class="card-header">
        <div>
          <h2 class="card-title">📈 قسم التقارير المالية والأرباح التفصيلي</h2>
          <p class="card-subtitle">تتبع إيرادات ومبيعات وتكاليف ومصاريف وصافي أرباح الورشة بشكل يومي وشهري (خاص بالمدير فقط)</p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <button type="button" id="print-financial-report-btn" class="btn btn-secondary btn-sm">
            🖨️ طباعة التقرير
          </button>
          <button type="button" id="pdf-financial-report-btn" class="btn btn-primary btn-sm">
            📄 تصدير PDF
          </button>
          <button type="button" id="export-financial-report-csv-btn" class="btn btn-success btn-sm">
            📥 تصدير CSV
          </button>
        </div>
      </div>

      <div class="report-toolbar">
        <div class="mode-switcher" role="tablist" aria-label="نوع التقرير المالي">
          <button
            type="button"
            id="report-tab-daily"
            class="mode-btn ${activeReportMode === 'daily' ? 'active' : ''}"
            data-report-mode="daily"
          >
            📅 التقرير اليومي
          </button>
          <button
            type="button"
            id="report-tab-monthly"
            class="mode-btn ${activeReportMode === 'monthly' ? 'active' : ''}"
            data-report-mode="monthly"
          >
            🗓️ التقرير الشهري
          </button>
        </div>

        <div class="report-filters">
          ${
            activeReportMode === 'daily'
              ? `
            <label class="report-filter-field">
              <span>الشهر:</span>
              <input type="month" id="report-daily-month-filter" class="form-input num" value="${escapeHtml(dailyMonthFilter)}" />
            </label>
            <label class="report-filter-field">
              <span>يوم محدد:</span>
              <input type="date" id="report-daily-date-filter" class="form-input num" value="${escapeHtml(dailyDateFilter)}" />
            </label>
          `
              : `
            <label class="report-filter-field">
              <span>السنة:</span>
              <select id="report-monthly-year-filter" class="form-select num">
                <option value="">كل السنوات</option>
                ${availableYears
                  .map(
                    (yr) =>
                      `<option value="${escapeHtml(yr)}" ${monthlyYearFilter === yr ? 'selected' : ''}>${escapeHtml(yr)}</option>`
                  )
                  .join('')}
              </select>
            </label>
            <label class="report-filter-field">
              <span>شهر محدد:</span>
              <input type="month" id="report-monthly-month-filter" class="form-input num" value="${escapeHtml(monthlyMonthFilter)}" />
            </label>
          `
          }
          ${
            hasActiveFilter
              ? `<button type="button" id="report-clear-filter-btn" class="btn btn-secondary btn-sm">✕ مسح الفلتر</button>`
              : ''
          }
        </div>
      </div>

      <div class="report-compare-grid">
        <div class="report-compare-card">
          <div class="report-compare-header">
            <span class="report-compare-title">📅 ملخص اليوم</span>
            <span class="badge badge-blue num">${escapeHtml(todayKey)}</span>
          </div>
          <div class="report-compare-stats">
            <div class="report-mini-stat">
              <div class="report-mini-label">المبيعات (<span class="num">${todayStats.ordersCount}</span> طلب)</div>
              <div class="report-mini-val num" style="color:var(--primary);">${formatMoney(todayStats.totalSales)}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">المصاريف</div>
              <div class="report-mini-val num" style="color:var(--warning);">${formatMoney(todayStats.totalExpenses)}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">صافي الربح</div>
              <div class="report-mini-val num" style="color:${todayStats.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(todayStats.netProfit)}</div>
            </div>
            <div class="report-mini-stat ${todayStats.totalRemaining > 0 ? 'debt-highlight' : ''}">
              <div class="report-mini-label">المتبقي (الذمم)</div>
              <div class="report-mini-val num" style="color:${todayStats.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(todayStats.totalRemaining)}</div>
            </div>
          </div>
        </div>

        <div class="report-compare-card">
          <div class="report-compare-header">
            <span class="report-compare-title">🗓️ ملخص هذا الشهر</span>
            <span class="badge badge-blue num">${escapeHtml(thisMonthKey)}</span>
          </div>
          <div class="report-compare-stats">
            <div class="report-mini-stat">
              <div class="report-mini-label">المبيعات (<span class="num">${thisMonthStats.ordersCount}</span> طلب)</div>
              <div class="report-mini-val num" style="color:var(--primary);">${formatMoney(thisMonthStats.totalSales)}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">المصاريف</div>
              <div class="report-mini-val num" style="color:var(--warning);">${formatMoney(thisMonthStats.totalExpenses)}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">صافي الربح</div>
              <div class="report-mini-val num" style="color:${thisMonthStats.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(thisMonthStats.netProfit)}</div>
            </div>
            <div class="report-mini-stat ${thisMonthStats.totalRemaining > 0 ? 'debt-highlight' : ''}">
              <div class="report-mini-label">المتبقي (الذمم)</div>
              <div class="report-mini-val num" style="color:${thisMonthStats.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(thisMonthStats.totalRemaining)}</div>
            </div>
          </div>
        </div>

        <div class="report-compare-card" style="background:${totals.netProfit >= 0 ? 'var(--success-soft)' : 'var(--danger-bg)'}; border-color:${totals.netProfit >= 0 ? '#a7f3d0' : 'var(--danger-border)'};">
          <div class="report-compare-header">
            <span class="report-compare-title">📊 إجمالي التقرير المعروض</span>
            <span class="badge ${totals.netProfit >= 0 ? 'badge-green' : 'badge-red'} num">${filteredRows.length} ${periodUnitLabel}</span>
          </div>
          <div class="report-compare-stats">
            <div class="report-mini-stat">
              <div class="report-mini-label">إجمالي المبيعات</div>
              <div class="report-mini-val num" style="color:var(--primary);">${formatMoney(totals.totalSales)}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">التكلفة + المصاريف</div>
              <div class="report-mini-val num" style="color:var(--warning);">${formatMoney(round2(totals.totalCost + totals.totalExpenses))}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">صافي الربح</div>
              <div class="report-mini-val num" style="color:${totals.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(totals.netProfit)}</div>
            </div>
            <div class="report-mini-stat">
              <div class="report-mini-label">هامش الربح الصافي</div>
              <div class="report-mini-val num" style="color:${profitMarginPct >= 0 ? 'var(--success)' : 'var(--danger)'};">${profitMarginPct}%</div>
            </div>
          </div>
        </div>
      </div>

      <div class="report-chart-box">
        <div class="report-chart-header">
          <h3 class="report-chart-title">
            📊 الرسم البياني للمبيعات والمصاريف وصافي الربح (${activeReportMode === 'daily' ? 'أحدث الأيام' : 'أحدث الأشهر'})
          </h3>
          <div class="report-chart-legend">
            <span class="legend-item"><span class="legend-swatch" style="background:#1d4ed8;"></span>المبيعات</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#d97706;"></span>المصاريف</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#047857;"></span>صافي الربح</span>
            <span class="legend-item"><span class="legend-swatch" style="background:#b91c1c;"></span>خسارة (سالب)</span>
          </div>
        </div>

        ${
          chartRows.length === 0
            ? `<div style="text-align:center; padding:26px 12px; color:var(--text-muted); background:#ffffff; border:1px solid var(--border); border-radius:10px;">
                لا توجد بيانات مالية لعرض الرسم البياني ضمن الفترة المحددة
              </div>`
            : `
          <div class="report-chart-bars" aria-label="رسم بياني مقارن للمبيعات والمصاريف وصافي الربح">
            ${chartRows
              .map((r) => {
                const salesPct = Math.max(r.totalSales > 0 ? 5 : 2, Math.round((r.totalSales / chartMax) * 100));
                const expPct = Math.max(r.totalExpenses > 0 ? 5 : 2, Math.round((r.totalExpenses / chartMax) * 100));
                const profitAbs = Math.abs(r.netProfit);
                const profitPct = Math.max(profitAbs > 0 ? 5 : 2, Math.round((profitAbs / chartMax) * 100));
                const profitClass = r.netProfit >= 0 ? 'profit-pos' : 'profit-neg';
                const shortLabel = activeReportMode === 'daily' ? r.period.slice(5) : r.period;
                return `
                  <div class="chart-group" title="${escapeHtml(r.period)} — مبيعات: ${formatMoney(r.totalSales)} | مصاريف: ${formatMoney(r.totalExpenses)} | صافي الربح: ${formatMoney(r.netProfit)}">
                    <div class="chart-bars-pair">
                      <div class="chart-bar-col">
                        <div class="chart-bar sales" style="height:${salesPct}%;" title="المبيعات: ${formatMoney(r.totalSales)}"></div>
                      </div>
                      <div class="chart-bar-col">
                        <div class="chart-bar expenses" style="height:${expPct}%;" title="المصاريف: ${formatMoney(r.totalExpenses)}"></div>
                      </div>
                      <div class="chart-bar-col">
                        <div class="chart-bar ${profitClass}" style="height:${profitPct}%;" title="صافي الربح: ${formatMoney(r.netProfit)}"></div>
                      </div>
                    </div>
                    <div class="chart-label num">${escapeHtml(shortLabel)}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        }
      </div>

      <div class="table-wrap">
        <table class="data-table" id="financial-report-table">
          <thead>
            <tr>
              <th>${periodColHeader}</th>
              <th>عدد الطلبات</th>
              <th>إجمالي المبيعات</th>
              <th>إجمالي التكلفة</th>
              <th>إجمالي المصاريف</th>
              <th>صافي الربح</th>
              <th>إجمالي المدفوع</th>
              <th>إجمالي المتبقي</th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredRows.length === 0
                ? `<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-muted);">لا توجد بيانات مالية مطابقة للفترة المحددة.</td></tr>`
                : filteredRows
                    .map(
                      (r) => `
              <tr class="${r.totalRemaining > 0 ? 'debt-highlight' : ''}">
                <td class="num" style="font-weight:800;">${escapeHtml(r.period)}</td>
                <td class="num">${r.ordersCount}</td>
                <td class="num" style="color:var(--primary); font-weight:700;">${formatMoney(r.totalSales)}</td>
                <td class="num" style="color:var(--text-secondary);">${formatMoney(r.totalCost)}</td>
                <td class="num" style="color:${r.totalExpenses > 0 ? 'var(--warning)' : 'var(--text-muted)'}; font-weight:${r.totalExpenses > 0 ? '700' : '500'};">${formatMoney(r.totalExpenses)}</td>
                <td class="num" style="font-weight:800; color:${r.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">
                  <span class="badge ${r.netProfit >= 0 ? 'badge-green' : 'badge-red'} num">${formatMoney(r.netProfit)}</span>
                </td>
                <td class="num" style="color:var(--text); font-weight:600;">${formatMoney(r.totalPaid)}</td>
                <td class="num" style="color:${r.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'}; font-weight:800;">${formatMoney(r.totalRemaining)}</td>
              </tr>
            `
                    )
                    .join('')
            }
          </tbody>
          ${
            filteredRows.length > 0
              ? `
            <tfoot>
              <tr>
                <td>الإجمالي (<span class="num">${filteredRows.length}</span> ${periodUnitLabel})</td>
                <td class="num">${totals.ordersCount}</td>
                <td class="num" style="color:var(--primary);">${formatMoney(totals.totalSales)}</td>
                <td class="num" style="color:var(--text-secondary);">${formatMoney(totals.totalCost)}</td>
                <td class="num" style="color:var(--warning);">${formatMoney(totals.totalExpenses)}</td>
                <td class="num" style="color:${totals.netProfit >= 0 ? 'var(--success)' : 'var(--danger)'};">${formatMoney(totals.netProfit)}</td>
                <td class="num">${formatMoney(totals.totalPaid)}</td>
                <td class="num" style="color:${totals.totalRemaining > 0 ? 'var(--danger)' : 'var(--success)'};">${formatMoney(totals.totalRemaining)}</td>
              </tr>
            </tfoot>
          `
              : ''
          }
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">🧑‍💻 أحدث الطلبات الواردة من الموظفين</h3>
          <p class="card-subtitle">متابعة فورية للطلبات المسجلة من تطبيق الموظف وحالة حساب التكلفة</p>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>الطلب</th>
              <th>الموظف</th>
              <th>العميل</th>
              <th>المبيع</th>
              <th>التكلفة / الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${
              employeeOrders.length === 0
                ? '<tr><td colspan="5" style="text-align:center; padding:18px; color:var(--text-muted);">لا توجد طلبات مسجلة من الموظفين بعد</td></tr>'
                : employeeOrders
                    .map(
                      (o) => `
                <tr class="${o.remaining > 0 ? 'debt-highlight' : ''}">
                  <td>
                    <span class="code-id">${escapeHtml(o.id)}</span>
                    <div style="font-size:12px; color:var(--text-muted);" class="num">${formatDateTimeAr(o.created_at)}</div>
                  </td>
                  <td><span class="badge badge-blue">${escapeHtml(o.created_by)}</span></td>
                  <td>${escapeHtml(o.client_name)}</td>
                  <td class="num">${formatMoney(o.total_sale)}</td>
                  <td>
                    ${
                      o.needsCost
                        ? `<button type="button" class="btn btn-warning btn-sm" data-kpi-set-cost="${escapeHtml(o.id)}">🧮 حساب التكلفة</button>`
                        : `<span class="num" style="font-weight:700;">${formatMoney(o.cost)}</span>`
                    }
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

  // Wire daily / monthly mode toggle
  container.querySelectorAll('[data-report-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = (btn as HTMLElement).dataset.reportMode as ReportMode;
      if (mode && mode !== activeReportMode) {
        soundEngine.click();
        activeReportMode = mode;
        renderKpisView(container);
      }
    });
  });

  // Wire filters
  const dailyMonthInput = container.querySelector('#report-daily-month-filter') as HTMLInputElement | null;
  dailyMonthInput?.addEventListener('change', () => {
    dailyMonthFilter = dailyMonthInput.value;
    if (dailyMonthFilter) dailyDateFilter = '';
    renderKpisView(container);
  });

  const dailyDateInput = container.querySelector('#report-daily-date-filter') as HTMLInputElement | null;
  dailyDateInput?.addEventListener('change', () => {
    dailyDateFilter = dailyDateInput.value;
    if (dailyDateFilter) dailyMonthFilter = '';
    renderKpisView(container);
  });

  const monthlyYearSelect = container.querySelector('#report-monthly-year-filter') as HTMLSelectElement | null;
  monthlyYearSelect?.addEventListener('change', () => {
    monthlyYearFilter = monthlyYearSelect.value;
    if (monthlyYearFilter) monthlyMonthFilter = '';
    renderKpisView(container);
  });

  const monthlyMonthInput = container.querySelector('#report-monthly-month-filter') as HTMLInputElement | null;
  monthlyMonthInput?.addEventListener('change', () => {
    monthlyMonthFilter = monthlyMonthInput.value;
    if (monthlyMonthFilter) monthlyYearFilter = '';
    renderKpisView(container);
  });

  container.querySelector('#report-clear-filter-btn')?.addEventListener('click', () => {
    soundEngine.click();
    if (activeReportMode === 'daily') {
      dailyMonthFilter = '';
      dailyDateFilter = '';
    } else {
      monthlyYearFilter = '';
      monthlyMonthFilter = '';
    }
    renderKpisView(container);
  });

  // Wire Print & PDF Export for Financial Report
  const handlePrintReport = async (action: 'print' | 'pdf') => {
    soundEngine.click();
    const filterSummary =
      activeReportMode === 'daily'
        ? dailyDateFilter
          ? `يوم محدد: ${dailyDateFilter}`
          : dailyMonthFilter
          ? `شهر: ${dailyMonthFilter}`
          : 'جميع الأيام المسجلة'
        : monthlyMonthFilter
        ? `شهر محدد: ${monthlyMonthFilter}`
        : monthlyYearFilter
        ? `سنة: ${monthlyYearFilter}`
        : 'جميع الأشهر المسجلة';

    const res = await printFinancialReport({
      reportMode: activeReportMode,
      filterSummary,
      rows: filteredRows,
      totals,
      overallCashbox: summary.cashbox,
      action,
    });
    if (res.canceled) return;
    if (res.ok) {
      soundEngine.save();
      showToast(
        action === 'pdf'
          ? `تم تصدير ${activeReportMode === 'daily' ? 'التقرير المالي اليومي' : 'التقرير المالي الشهري'} بصيغة PDF`
          : 'تم إرسال التقرير المالي للطباعة',
        'success'
      );
    } else {
      soundEngine.warning();
      showToast(res.error || 'تعذر طباعة أو تصدير التقرير المالي', 'danger');
    }
  };

  container.querySelector('#print-financial-report-btn')?.addEventListener('click', () => {
    void handlePrintReport('print');
  });
  container.querySelector('#pdf-financial-report-btn')?.addEventListener('click', () => {
    void handlePrintReport('pdf');
  });

  // Wire CSV export
  container.querySelector('#export-financial-report-csv-btn')?.addEventListener('click', () => {
    if (filteredRows.length === 0) {
      soundEngine.warning();
      showToast('لا توجد بيانات مالية لتصديرها في الفترة المحددة', 'warning');
      return;
    }
    soundEngine.save();
    const filename =
      activeReportMode === 'daily'
        ? `laser_crm_daily_financial_report_${todayKey}.csv`
        : `laser_crm_monthly_financial_report_${thisMonthKey}.csv`;
    const headers = [
      periodColHeader,
      'عدد الطلبات',
      'إجمالي المبيعات',
      'إجمالي التكلفة',
      'إجمالي المصاريف',
      'صافي الربح',
      'إجمالي المدفوع',
      'إجمالي المتبقي',
    ];
    const rowsData: (string | number)[][] = filteredRows.map((r) => [
      r.period,
      r.ordersCount,
      r.totalSales,
      r.totalCost,
      r.totalExpenses,
      r.netProfit,
      r.totalPaid,
      r.totalRemaining,
    ]);
    rowsData.push([
      `الإجمالي (${filteredRows.length} ${periodUnitLabel})`,
      totals.ordersCount,
      totals.totalSales,
      totals.totalCost,
      totals.totalExpenses,
      totals.netProfit,
      totals.totalPaid,
      totals.totalRemaining,
    ]);
    downloadCSV(filename, headers, rowsData);
    showToast(
      `تم تصدير ${activeReportMode === 'daily' ? 'التقرير المالي اليومي' : 'التقرير المالي الشهري'} بصيغة CSV بنجاح`,
      'success'
    );
  });

  // Wire employee order cost buttons
  container.querySelectorAll('[data-kpi-set-cost]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = (btn as HTMLElement).dataset.kpiSetCost;
      const ord = store.getSnapshot().orders.find((o) => o.id === orderId);
      if (ord) openEditOrderModal(ord);
    });
  });
}
