import { Client, ClientWithStats, Invoice, Order, Payment, PricingItem, SupplierBill } from './types';
import { escapeHtml, formatDateTimeAr, formatMoney, formatSyp, formatUsd, todayISO } from './utils';

export type PrintActionMode = 'print' | 'pdf';

export interface PrintOutcome {
  ok: boolean;
  filePath?: string;
  canceled?: boolean;
  error?: string;
  viaBrowser?: boolean;
}

function buildPrintableDocument(title: string, subtitle: string, bodyHtml: string, landscape = false): string {
  const printedAt = formatDateTimeAr(new Date().toISOString());
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4 ${landscape ? 'landscape' : 'portrait'};
      margin: 12mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: "Segoe UI", Tahoma, "Noto Naskh Arabic", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 13px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .num, .code-id {
      font-variant-numeric: tabular-nums;
      font-family: "Consolas", "Courier New", monospace;
    }
    .code-id {
      font-weight: 700;
      color: #1d4ed8;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 2px solid #1e293b;
      padding-bottom: 12px;
      margin-bottom: 16px;
    }
    .doc-brand {
      font-size: 20px;
      font-weight: 800;
      color: #0f172a;
    }
    .doc-subtitle {
      font-size: 12.5px;
      color: #475569;
      margin-top: 2px;
    }
    .doc-meta {
      text-align: left;
      font-size: 12px;
      color: #334155;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 16px;
    }
    .summary-grid.cols-3 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .summary-box {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .summary-box.debt {
      background: #fde8e8;
      border-color: #f8b4b4;
    }
    .summary-box.success {
      background: #ecfdf5;
      border-color: #a7f3d0;
    }
    .summary-box.primary {
      background: #eff6ff;
      border-color: #bfdbfe;
    }
    .summary-label {
      font-size: 11.5px;
      color: #475569;
      margin-bottom: 4px;
    }
    .summary-val {
      font-size: 16px;
      font-weight: 800;
    }
    .info-box {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 12px 14px;
      margin-bottom: 14px;
      background: #ffffff;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8px;
      font-size: 12px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 7px 8px;
      text-align: right;
      vertical-align: middle;
    }
    thead th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 800;
    }
    tfoot td {
      background: #f8fafc;
      font-weight: 800;
      border-top: 2px solid #64748b;
    }
    tr.debt-row td {
      background: #fde8e8;
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      border: 1px solid transparent;
    }
    .badge-green { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .badge-red { background: #fde8e8; color: #b91c1c; border-color: #f8b4b4; }
    .badge-amber { background: #fffbeb; color: #b45309; border-color: #fcd34d; }
    .badge-blue { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .photo-box {
      margin: 14px 0;
      text-align: center;
    }
    .photo-box img {
      max-height: 220px;
      max-width: 100%;
      border-radius: 8px;
      border: 1px solid #cbd5e1;
    }
    .doc-footer {
      margin-top: 20px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <div class="doc-brand">⚡ ورشة ومطبعة الليزر — LASER CRM</div>
      <div class="doc-subtitle">${escapeHtml(title)}${subtitle ? ` — ${escapeHtml(subtitle)}` : ''}</div>
    </div>
    <div class="doc-meta">
      <div><strong>تاريخ الطباعة:</strong> <span class="num">${escapeHtml(printedAt)}</span></div>
    </div>
  </div>

  ${bodyHtml}

  <div class="doc-footer">
    <span>LASER CRM Desktop — مستند رسمي</span>
    <span class="num">${escapeHtml(todayISO())}</span>
  </div>
</body>
</html>`;
}

async function dispatchPrintOrPdf(
  html: string,
  action: PrintActionMode,
  suggestedFileName: string,
  landscape = false
): Promise<PrintOutcome> {
  // 1. Native Electron Desktop printing & direct Save-to-PDF
  if (typeof window !== 'undefined' && window.desktopApp?.printHtml) {
    try {
      const res = await window.desktopApp.printHtml({
        html,
        pdf: action === 'pdf',
        landscape,
        suggestedFileName,
      });
      return res;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'تعذر تنفيذ الطباعة' };
    }
  }

  // 2. Web browser fallback via isolated hidden iframe (prints cleanly without app chrome; user can pick Printer or Save as PDF)
  try {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      window.print();
      return { ok: true, viaBrowser: true };
    }

    doc.open();
    doc.write(html);
    doc.close();

    await new Promise<void>((resolve) => {
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(() => iframe.remove(), 1200);
          resolve();
        }
      }, 220);
    });
    return { ok: true, viaBrowser: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'تعذر فتح نافذة الطباعة' };
  }
}

export async function printSingleInvoice(
  invoice: Invoice,
  order: Order | undefined,
  client: Client | undefined,
  payments: Payment[],
  action: PrintActionMode
): Promise<PrintOutcome> {
  const statusBadge =
    invoice.remaining_amount <= 0
      ? '<span class="badge badge-green">مسددة</span>'
      : invoice.paid_amount > 0
      ? '<span class="badge badge-amber">مدفوعة جزئياً</span>'
      : '<span class="badge badge-red">غير مسددة</span>';

  const bodyHtml = `
    <div class="info-box" style="display:flex; justify-content:space-between; gap:16px; flex-wrap:wrap;">
      <div>
        <div style="font-size:11.5px; color:#64748b;">بيانات العميل</div>
        <div style="font-size:17px; font-weight:800;">${escapeHtml(invoice.client_name)}</div>
        <div style="color:#475569;">المعرف: <span class="code-id">${escapeHtml(invoice.client_id)}</span>${client?.phone ? ` | الهاتف: <span class="num">${escapeHtml(client.phone)}</span>` : ''}${client?.tier ? ` | الفئة: <strong>${escapeHtml(client.tier)}</strong>` : ''}</div>
      </div>
      <div style="text-align:left;">
        <div>رقم الفاتورة: <span class="code-id">${escapeHtml(invoice.id)}</span></div>
        <div>رقم الطلب: <span class="code-id">${escapeHtml(invoice.order_id)}</span></div>
        <div>تاريخ الفاتورة: <span class="num">${escapeHtml(invoice.invoice_date)}</span></div>
        <div style="margin-top:4px;">الحالة: ${statusBadge}</div>
      </div>
    </div>

    <div class="summary-grid cols-3">
      <div class="summary-box primary">
        <div class="summary-label">إجمالي الفاتورة</div>
        <div class="summary-val num" style="color:#1d4ed8;">${formatMoney(invoice.total_amount)}</div>
      </div>
      <div class="summary-box success">
        <div class="summary-label">المبلغ المدفوع</div>
        <div class="summary-val num" style="color:#047857;">${formatMoney(invoice.paid_amount)}</div>
      </div>
      <div class="summary-box ${invoice.remaining_amount > 0 ? 'debt' : 'success'}">
        <div class="summary-label">المبلغ المتبقي</div>
        <div class="summary-val num" style="color:${invoice.remaining_amount > 0 ? '#b91c1c' : '#047857'};">${formatMoney(invoice.remaining_amount)}</div>
      </div>
    </div>

    ${invoice.notes ? `<div class="info-box"><strong>ملاحظات الطلب:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}

    ${
      order?.photo_path
        ? `<div class="photo-box">
            <div style="font-weight:700; margin-bottom:6px; text-align:right;">صورة الطلب المرفقة:</div>
            <img src="${escapeHtml(order.photo_path)}" alt="صورة الطلب" />
           </div>`
        : ''
    }

    <div style="font-weight:800; margin-top:12px; margin-bottom:6px;">سجل الدفعات (${payments.length})</div>
    ${
      payments.length === 0
        ? '<div class="info-box" style="color:#64748b;">لا توجد دفعات مسجلة حتى الآن.</div>'
        : `<table>
            <thead>
              <tr><th>#</th><th>المبلغ</th><th>التاريخ والوقت</th><th>المستلم</th><th>ملاحظات</th></tr>
            </thead>
            <tbody>
              ${payments
                .map(
                  (p) => `<tr>
                    <td class="num">${p.id}</td>
                    <td class="num" style="font-weight:700; color:#047857;">${formatMoney(p.amount)}</td>
                    <td class="num">${escapeHtml(formatDateTimeAr(p.paid_at))}</td>
                    <td>${escapeHtml(p.received_by)}</td>
                    <td>${escapeHtml(p.notes || '—')}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`
    }
  `;

  const html = buildPrintableDocument(`فاتورة عميل ${invoice.id}`, invoice.client_name, bodyHtml, false);
  return dispatchPrintOrPdf(html, action, `invoice-${invoice.id}.pdf`, false);
}

export async function printClientInvoicesList(
  invoices: Invoice[],
  filterLabel: string,
  action: PrintActionMode
): Promise<PrintOutcome> {
  const totalAmount = invoices.reduce((s, i) => s + i.total_amount, 0);
  const totalPaid = invoices.reduce((s, i) => s + i.paid_amount, 0);
  const totalRem = invoices.reduce((s, i) => s + i.remaining_amount, 0);

  const bodyHtml = `
    <div class="summary-grid">
      <div class="summary-box">
        <div class="summary-label">عدد الفواتير</div>
        <div class="summary-val num">${invoices.length}</div>
      </div>
      <div class="summary-box primary">
        <div class="summary-label">إجمالي الفواتير</div>
        <div class="summary-val num" style="color:#1d4ed8;">${formatMoney(totalAmount)}</div>
      </div>
      <div class="summary-box success">
        <div class="summary-label">إجمالي المدفوع</div>
        <div class="summary-val num" style="color:#047857;">${formatMoney(totalPaid)}</div>
      </div>
      <div class="summary-box ${totalRem > 0 ? 'debt' : 'success'}">
        <div class="summary-label">إجمالي المتبقي</div>
        <div class="summary-val num" style="color:${totalRem > 0 ? '#b91c1c' : '#047857'};">${formatMoney(totalRem)}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>رقم الفاتورة</th>
          <th>التاريخ</th>
          <th>رقم الطلب</th>
          <th>العميل</th>
          <th>الإجمالي</th>
          <th>المدفوع</th>
          <th>المتبقي</th>
          <th>الحالة</th>
        </tr>
      </thead>
      <tbody>
        ${
          invoices.length === 0
            ? '<tr><td colspan="8" style="text-align:center; padding:18px;">لا توجد فواتير مطابقة</td></tr>'
            : invoices
                .map(
                  (inv) => `<tr class="${inv.remaining_amount > 0 ? 'debt-row' : ''}">
                    <td class="code-id">${escapeHtml(inv.id)}</td>
                    <td class="num">${escapeHtml(inv.invoice_date)}</td>
                    <td class="code-id">${escapeHtml(inv.order_id)}</td>
                    <td><strong>${escapeHtml(inv.client_name)}</strong></td>
                    <td class="num">${formatMoney(inv.total_amount)}</td>
                    <td class="num" style="color:#047857;">${formatMoney(inv.paid_amount)}</td>
                    <td class="num" style="font-weight:800; color:${inv.remaining_amount > 0 ? '#b91c1c' : '#047857'};">${formatMoney(inv.remaining_amount)}</td>
                    <td>${escapeHtml(inv.status)}</td>
                  </tr>`
                )
                .join('')
        }
      </tbody>
      ${
        invoices.length > 0
          ? `<tfoot>
              <tr>
                <td colspan="4">الإجمالي (${invoices.length} فاتورة)</td>
                <td class="num">${formatMoney(totalAmount)}</td>
                <td class="num">${formatMoney(totalPaid)}</td>
                <td class="num">${formatMoney(totalRem)}</td>
                <td></td>
              </tr>
            </tfoot>`
          : ''
      }
    </table>
  `;

  const html = buildPrintableDocument('سجل فواتير العملاء', filterLabel, bodyHtml, true);
  return dispatchPrintOrPdf(html, action, `client-invoices-${todayISO()}.pdf`, true);
}

export async function printSupplierBillsList(
  bills: SupplierBill[],
  filterLabel: string,
  action: PrintActionMode
): Promise<PrintOutcome> {
  const totalAmount = bills.reduce((s, b) => s + b.total_amount, 0);
  const totalPaid = bills.reduce((s, b) => s + b.paid_amount, 0);
  const totalRem = bills.reduce((s, b) => s + b.remaining_amount, 0);

  const bodyHtml = `
    <div class="summary-grid">
      <div class="summary-box">
        <div class="summary-label">عدد الفواتير</div>
        <div class="summary-val num">${bills.length}</div>
      </div>
      <div class="summary-box primary">
        <div class="summary-label">إجمالي الفواتير</div>
        <div class="summary-val num" style="color:#1d4ed8;">${formatMoney(totalAmount)}</div>
      </div>
      <div class="summary-box success">
        <div class="summary-label">إجمالي المدفوع</div>
        <div class="summary-val num" style="color:#047857;">${formatMoney(totalPaid)}</div>
      </div>
      <div class="summary-box ${totalRem > 0 ? 'debt' : 'success'}">
        <div class="summary-label">إجمالي المستحق</div>
        <div class="summary-val num" style="color:${totalRem > 0 ? '#b91c1c' : '#047857'};">${formatMoney(totalRem)}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th>رقم الفاتورة</th>
          <th>التاريخ</th>
          <th>المورد</th>
          <th>الإجمالي</th>
          <th>المدفوع</th>
          <th>المتبقي</th>
          <th>ملاحظات</th>
        </tr>
      </thead>
      <tbody>
        ${
          bills.length === 0
            ? '<tr><td colspan="7" style="text-align:center; padding:18px;">لا توجد فواتير موردين مطابقة</td></tr>'
            : bills
                .map(
                  (b) => `<tr class="${b.remaining_amount > 0 ? 'debt-row' : ''}">
                    <td class="code-id">${escapeHtml(b.id)}</td>
                    <td class="num">${escapeHtml(b.bill_date)}</td>
                    <td><strong>${escapeHtml(b.supplier_name)}</strong> (${escapeHtml(b.supplier_id)})</td>
                    <td class="num">${formatMoney(b.total_amount)}</td>
                    <td class="num" style="color:#047857;">${formatMoney(b.paid_amount)}</td>
                    <td class="num" style="font-weight:800; color:${b.remaining_amount > 0 ? '#b91c1c' : '#047857'};">${formatMoney(b.remaining_amount)}</td>
                    <td>${escapeHtml(b.notes || '—')}</td>
                  </tr>`
                )
                .join('')
        }
      </tbody>
      ${
        bills.length > 0
          ? `<tfoot>
              <tr>
                <td colspan="3">الإجمالي (${bills.length} فاتورة)</td>
                <td class="num">${formatMoney(totalAmount)}</td>
                <td class="num">${formatMoney(totalPaid)}</td>
                <td class="num">${formatMoney(totalRem)}</td>
                <td></td>
              </tr>
            </tfoot>`
          : ''
      }
    </table>
  `;

  const html = buildPrintableDocument('سجل فواتير الموردين', filterLabel, bodyHtml, true);
  return dispatchPrintOrPdf(html, action, `supplier-bills-${todayISO()}.pdf`, true);
}

export interface PrintableFinancialRow {
  period: string;
  ordersCount: number;
  totalSales: number;
  totalCost: number;
  totalExpenses: number;
  netProfit: number;
  totalPaid: number;
  totalRemaining: number;
}

export async function printFinancialReport(input: {
  reportMode: 'daily' | 'monthly';
  filterSummary: string;
  rows: PrintableFinancialRow[];
  totals: PrintableFinancialRow;
  overallCashbox: number;
  action: PrintActionMode;
}): Promise<PrintOutcome> {
  const isDaily = input.reportMode === 'daily';
  const periodColHeader = isDaily ? 'التاريخ' : 'الشهر';
  const periodUnit = isDaily ? 'يوم' : 'شهر';
  const title = isDaily ? 'التقرير المالي والأرباح اليومي' : 'التقرير المالي والأرباح الشهري';

  const bodyHtml = `
    <div class="summary-grid">
      <div class="summary-box primary">
        <div class="summary-label">إجمالي المبيعات (${input.totals.ordersCount} طلب)</div>
        <div class="summary-val num" style="color:#1d4ed8;">${formatMoney(input.totals.totalSales)}</div>
      </div>
      <div class="summary-box">
        <div class="summary-label">التكلفة + المصاريف</div>
        <div class="summary-val num" style="color:#b45309;">${formatMoney(Number((input.totals.totalCost + input.totals.totalExpenses).toFixed(2)))}</div>
      </div>
      <div class="summary-box ${input.totals.netProfit >= 0 ? 'success' : 'debt'}">
        <div class="summary-label">صافي الأرباح (بعد المصاريف)</div>
        <div class="summary-val num" style="color:${input.totals.netProfit >= 0 ? '#047857' : '#b91c1c'};">${formatMoney(input.totals.netProfit)}</div>
      </div>
      <div class="summary-box ${input.totals.totalRemaining > 0 ? 'debt' : 'success'}">
        <div class="summary-label">إجمالي الذمم (المتبقي)</div>
        <div class="summary-val num" style="color:${input.totals.totalRemaining > 0 ? '#b91c1c' : '#047857'};">${formatMoney(input.totals.totalRemaining)}</div>
      </div>
    </div>

    <div class="info-box" style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px;">
      <span><strong>الفلتر المطبق:</strong> ${escapeHtml(input.filterSummary)}</span>
      <span><strong>رصيد الخزينة الإجمالي الحالي:</strong> <span class="num" style="font-weight:800; color:#1d4ed8;">${formatMoney(input.overallCashbox)}</span></span>
    </div>

    <table>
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
          input.rows.length === 0
            ? '<tr><td colspan="8" style="text-align:center; padding:18px;">لا توجد بيانات مالية ضمن الفترة المحددة</td></tr>'
            : input.rows
                .map(
                  (r) => `<tr class="${r.totalRemaining > 0 ? 'debt-row' : ''}">
                    <td class="num" style="font-weight:700;">${escapeHtml(r.period)}</td>
                    <td class="num">${r.ordersCount}</td>
                    <td class="num" style="color:#1d4ed8; font-weight:700;">${formatMoney(r.totalSales)}</td>
                    <td class="num">${formatMoney(r.totalCost)}</td>
                    <td class="num" style="color:#b45309;">${formatMoney(r.totalExpenses)}</td>
                    <td class="num" style="font-weight:800; color:${r.netProfit >= 0 ? '#047857' : '#b91c1c'};">${formatMoney(r.netProfit)}</td>
                    <td class="num">${formatMoney(r.totalPaid)}</td>
                    <td class="num" style="font-weight:800; color:${r.totalRemaining > 0 ? '#b91c1c' : '#047857'};">${formatMoney(r.totalRemaining)}</td>
                  </tr>`
                )
                .join('')
        }
      </tbody>
      ${
        input.rows.length > 0
          ? `<tfoot>
              <tr>
                <td>الإجمالي (${input.rows.length} ${periodUnit})</td>
                <td class="num">${input.totals.ordersCount}</td>
                <td class="num">${formatMoney(input.totals.totalSales)}</td>
                <td class="num">${formatMoney(input.totals.totalCost)}</td>
                <td class="num">${formatMoney(input.totals.totalExpenses)}</td>
                <td class="num">${formatMoney(input.totals.netProfit)}</td>
                <td class="num">${formatMoney(input.totals.totalPaid)}</td>
                <td class="num">${formatMoney(input.totals.totalRemaining)}</td>
              </tr>
            </tfoot>`
          : ''
      }
    </table>
  `;

  const html = buildPrintableDocument(title, input.filterSummary, bodyHtml, true);
  return dispatchPrintOrPdf(html, input.action, `financial-report-${input.reportMode}-${todayISO()}.pdf`, true);
}

export async function printEmployeeSalesReport(input: {
  subView: 'orders' | 'clients';
  summary: { totalSales: number; cashbox: number; totalRemaining: number };
  orders: Order[];
  clients: ClientWithStats[];
  action: PrintActionMode;
}): Promise<PrintOutcome> {
  const isOrders = input.subView === 'orders';
  const title = isOrders ? 'تقرير سجل المبيعات والطلبات' : 'تقرير سجل العملاء والأرصدة';

  const tableHtml = isOrders
    ? `<table>
        <thead>
          <tr>
            <th>رقم الطلب</th>
            <th>التاريخ</th>
            <th>العميل</th>
            <th>الفاتورة</th>
            <th>المبيع كامل</th>
            <th>المدفوع</th>
            <th>المتبقي</th>
            <th>المدخل</th>
            <th>ملاحظات</th>
          </tr>
        </thead>
        <tbody>
          ${
            input.orders.length === 0
              ? '<tr><td colspan="9" style="text-align:center; padding:18px;">لا توجد طلبات مطابقة</td></tr>'
              : input.orders
                  .map(
                    (o) => `<tr class="${o.remaining > 0 ? 'debt-row' : ''}">
                      <td class="code-id">${escapeHtml(o.id)}</td>
                      <td class="num">${escapeHtml(o.order_date)}</td>
                      <td><strong>${escapeHtml(o.client_name)}</strong></td>
                      <td class="code-id">${escapeHtml(o.invoice_id)}</td>
                      <td class="num">${formatMoney(o.total_sale)}</td>
                      <td class="num" style="color:#047857;">${formatMoney(o.paid)}</td>
                      <td class="num" style="font-weight:800; color:${o.remaining > 0 ? '#b91c1c' : '#047857'};">${formatMoney(o.remaining)}</td>
                      <td>${escapeHtml(o.created_by)}</td>
                      <td>${escapeHtml(o.notes || '—')}</td>
                    </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>`
    : `<table>
        <thead>
          <tr>
            <th>المعرف</th>
            <th>اسم العميل</th>
            <th>الهاتف</th>
            <th>الفئة</th>
            <th>الطلبات</th>
            <th>المبيعات</th>
            <th>المدفوع</th>
            <th>المتبقي</th>
            <th>آخر طلب</th>
          </tr>
        </thead>
        <tbody>
          ${
            input.clients.length === 0
              ? '<tr><td colspan="9" style="text-align:center; padding:18px;">لا يوجد عملاء مطابقون</td></tr>'
              : input.clients
                  .map(
                    (c) => `<tr class="${c.total_remaining > 0 ? 'debt-row' : ''}">
                      <td class="code-id">${escapeHtml(c.id)}</td>
                      <td><strong>${escapeHtml(c.name)}</strong></td>
                      <td class="num">${escapeHtml(c.phone || '—')}</td>
                      <td>${escapeHtml(c.tier)}</td>
                      <td class="num">${c.orders_count}</td>
                      <td class="num">${formatMoney(c.total_sales)}</td>
                      <td class="num" style="color:#047857;">${formatMoney(c.total_paid)}</td>
                      <td class="num" style="font-weight:800; color:${c.total_remaining > 0 ? '#b91c1c' : '#047857'};">${formatMoney(c.total_remaining)}</td>
                      <td class="num">${escapeHtml(c.last_order_date || '—')}</td>
                    </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>`;

  const bodyHtml = `
    <div class="summary-grid cols-3">
      <div class="summary-box primary">
        <div class="summary-label">إجمالي المبيعات</div>
        <div class="summary-val num" style="color:#1d4ed8;">${formatMoney(input.summary.totalSales)}</div>
      </div>
      <div class="summary-box success">
        <div class="summary-label">الموجود في الخزينة</div>
        <div class="summary-val num" style="color:#047857;">${formatMoney(input.summary.cashbox)}</div>
      </div>
      <div class="summary-box ${input.summary.totalRemaining > 0 ? 'debt' : 'success'}">
        <div class="summary-label">المتبقي على العملاء</div>
        <div class="summary-val num" style="color:${input.summary.totalRemaining > 0 ? '#b91c1c' : '#047857'};">${formatMoney(input.summary.totalRemaining)}</div>
      </div>
    </div>
    ${tableHtml}
  `;

  const html = buildPrintableDocument(title, `إجمالي السجلات: ${isOrders ? input.orders.length : input.clients.length}`, bodyHtml, true);
  return dispatchPrintOrPdf(html, input.action, `sales-${input.subView}-${todayISO()}.pdf`, true);
}

export async function printPricingTable(input: {
  items: PricingItem[];
  usdRate: number;
  hourlyUsd: number;
  hourlyNote: string;
  isEmployeeView: boolean;
  action: PrintActionMode;
}): Promise<PrintOutcome> {
  const hourlySyp = input.hourlyUsd * input.usdRate;
  const availableCount = input.items.filter((i) => !i.isOutOfStock).length;
  const outCount = input.items.length - availableCount;

  const bodyHtml = `
    <div class="summary-grid cols-3">
      <div class="summary-box primary">
        <div class="summary-label">تسعيرة الساعة الواحدة (للطلبات طويلة المدة)</div>
        <div class="summary-val num" style="color:#1d4ed8;">
          ${input.isEmployeeView ? `${formatSyp(hourlySyp)} ل.س` : `$${formatUsd(input.hourlyUsd)} (${formatSyp(hourlySyp)} ل.س)`}
        </div>
      </div>
      <div class="summary-box success">
        <div class="summary-label">المواد المتوفرة</div>
        <div class="summary-val num" style="color:#047857;">${availableCount}</div>
      </div>
      <div class="summary-box ${outCount > 0 ? 'debt' : ''}">
        <div class="summary-label">مواد منتهية (غير متوفرة)</div>
        <div class="summary-val num" style="color:${outCount > 0 ? '#b91c1c' : '#475569'};">${outCount}</div>
      </div>
    </div>

    ${
      !input.isEmployeeView
        ? `<div class="info-box"><strong>سعر الصرف المعتمد:</strong> <span class="num">1$ = ${formatSyp(input.usdRate)} ل.س</span>${input.hourlyNote ? ` — ${escapeHtml(input.hourlyNote)}` : ''}</div>`
        : input.hourlyNote
        ? `<div class="info-box"><strong>ملاحظة تسعير الساعة:</strong> ${escapeHtml(input.hourlyNote)}</div>`
        : ''
    }

    <table>
      <thead>
        <tr>
          <th>اسم المادة</th>
          ${
            input.isEmployeeView
              ? '<th>سعر المفرق (ل.س / 1 سم)</th><th>سعر الجملة (ل.س / 1 سم)</th>'
              : '<th>سعر المفرق ($ / ل.س لكل 1 سم)</th><th>سعر الجملة ($ / ل.س لكل 1 سم)</th>'
          }
          <th>حالة التوفر</th>
          <th>ملاحظات</th>
        </tr>
      </thead>
      <tbody>
        ${
          input.items.length === 0
            ? '<tr><td colspan="5" style="text-align:center; padding:18px;">لا توجد مواد في جدول التسعير</td></tr>'
            : input.items
                .map((item) => {
                  const retailSyp = item.retailUsd * input.usdRate;
                  const wholesaleSyp = item.wholesaleUsd * input.usdRate;
                  return `<tr class="${item.isOutOfStock ? 'debt-row' : ''}">
                    <td><strong>${escapeHtml(item.name)}</strong>${!input.isEmployeeView ? ` <span class="code-id" style="font-size:11px;">(${escapeHtml(item.id)})</span>` : ''}</td>
                    <td class="num" style="font-weight:700; color:#1d4ed8;">
                      ${
                        input.isEmployeeView
                          ? `${formatSyp(retailSyp)} ل.س`
                          : `$${formatUsd(item.retailUsd)} — ${formatSyp(retailSyp)} ل.س`
                      }
                    </td>
                    <td class="num" style="font-weight:700; color:#047857;">
                      ${
                        input.isEmployeeView
                          ? `${formatSyp(wholesaleSyp)} ل.س`
                          : `$${formatUsd(item.wholesaleUsd)} — ${formatSyp(wholesaleSyp)} ل.س`
                      }
                    </td>
                    <td>${item.isOutOfStock ? '<span class="badge badge-red">انتهت المادة</span>' : '<span class="badge badge-green">متوفرة</span>'}</td>
                    <td>${escapeHtml(item.notes || '—')}</td>
                  </tr>`;
                })
                .join('')
        }
      </tbody>
    </table>
  `;

  const title = input.isEmployeeView ? 'جدول التسعير بالليرة السورية' : 'جدول تسعير المواد الرسمي';
  const html = buildPrintableDocument(title, `إجمالي المواد: ${input.items.length}`, bodyHtml, false);
  return dispatchPrintOrPdf(html, input.action, `pricing-table-${todayISO()}.pdf`, false);
}
