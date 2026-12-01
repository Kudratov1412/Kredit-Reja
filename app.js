"use strict";

/* ============================================================
   KreditReja — kredit to'lov jadvali kalkulyatori
   ============================================================ */

const STORAGE_KEY = "kreditreja.state.v1";

const DEFAULTS = Object.freeze({
  totalAmount: 120000000,
  downPayment: 24000000,
  annualRate: 18,
  termMonths: 36,
  recurringExtra: 500000,
});

function getDefaultFirstPaymentDate(day = 5) {
  const today = new Date();
  const target = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  const safeDay = clamp(Math.round(toNumber(day, 5)) || 5, 1, lastDay);
  return new Date(target.getFullYear(), target.getMonth(), safeDay);
}

function createDefaultState() {
  return {
    ...DEFAULTS,
    firstPaymentDate: toISODate(getDefaultFirstPaymentDate()),
    extraOverrides: {},
  };
}

const els = {
  form: document.getElementById("loanForm"),
  totalAmount: document.getElementById("totalAmount"),
  downPayment: document.getElementById("downPayment"),
  annualRate: document.getElementById("annualRate"),
  termMonths: document.getElementById("termMonths"),
  firstPaymentDate: document.getElementById("firstPaymentDate"),
  firstPaymentDateHint: document.getElementById("firstPaymentDateHint"),
  recurringExtra: document.getElementById("recurringExtra"),
  downPaymentHint: document.getElementById("downPaymentHint"),
  loanPreview: document.getElementById("loanPreview"),
  loanShare: document.getElementById("loanShare"),
  monthlyPayment: document.getElementById("monthlyPayment"),
  monthlyNote: document.getElementById("monthlyNote"),
  summaryTerm: document.getElementById("summaryTerm"),
  statPrincipal: document.getElementById("statPrincipal"),
  statInterest: document.getElementById("statInterest"),
  statTotal: document.getElementById("statTotal"),
  donut: document.getElementById("donut"),
  donutValue: document.getElementById("donutValue"),
  savingsCard: document.getElementById("savingsCard"),
  savingsTitle: document.getElementById("savingsTitle"),
  savingsAmount: document.getElementById("savingsAmount"),
  savingsTerm: document.getElementById("savingsTerm"),
  savingsHint: document.getElementById("savingsHint"),
  chart: document.getElementById("balanceChart"),
  scheduleBody: document.getElementById("scheduleBody"),
  rowCount: document.getElementById("rowCount"),
  sumBase: document.getElementById("sumBase"),
  sumInterest: document.getElementById("sumInterest"),
  sumPrincipal: document.getElementById("sumPrincipal"),
  sumExtra: document.getElementById("sumExtra"),
  sumTotal: document.getElementById("sumTotal"),
  sumBalance: document.getElementById("sumBalance"),
  tableFootMeta: document.getElementById("tableFootMeta"),
  printMeta: document.getElementById("printMeta"),
  toast: document.getElementById("toast"),
  year: document.getElementById("year"),
  printBtn: document.getElementById("printBtn"),
  downloadBtn: document.getElementById("downloadBtn"),
  resetBtn: document.getElementById("resetBtn"),
  clearExtrasBtn: document.getElementById("clearExtrasBtn"),
};

let state = loadState();
let lastResult = null;
let formTimer = 0;
let tableRaf = 0;
let chartRaf = 0;
let saveTimer = 0;
let toastTimer = 0;

const moneyFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const pctFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/* ---------- Helpers ---------- */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function formatMoney(value) {
  return moneyFmt.format(Math.round(toNumber(value)));
}

function formatPct(value) {
  return `${pctFmt.format(toNumber(value))}%`;
}

function formatRate(value) {
  const number = toNumber(value);
  const rounded = Math.round(number * 100) / 100;
  return String(rounded).replace(".", ",");
}

function parseAmount(value) {
  return Number(String(value).replace(/\D/g, "")) || 0;
}

function parseRate(value) {
  const cleaned = String(value).replace(",", ".").replace(/[^\d.]/g, "");
  const parts = cleaned.split(".");
  const normalized = parts.length > 1 ? `${parts[0]}.${parts.slice(1).join("")}` : cleaned;
  const number = parseFloat(normalized);
  return Number.isFinite(number) ? number : 0;
}

function formatCompact(value) {
  const number = Math.round(toNumber(value));
  if (number >= 1e9) {
    return `${(number / 1e9).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} mlrd`;
  }
  if (number >= 1e6) return `${Math.round(number / 1e6)} mln`;
  if (number >= 1e3) return `${Math.round(number / 1e3)} ming`;
  return String(number);
}

/* ---------- Payment dates ---------- */

const WEEKDAY_NAMES = Object.freeze([
  "yakshanba",
  "dushanba",
  "seshanba",
  "chorshanba",
  "payshanba",
  "juma",
  "shanba",
]);

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "—";
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`;
}

function weekdayName(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  return WEEKDAY_NAMES[date.getDay()];
}

function toISODate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseISODate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const date = new Date(year, month, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function todayStart() {
  return startOfDay(new Date());
}

function rollForwardDate(date, minDate) {
  const day = date.getDate();
  const candidate = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
  const lastDay = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
  candidate.setDate(Math.min(day, lastDay));
  if (candidate >= minDate) return candidate;

  const next = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 1);
  const nextLastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
  next.setDate(Math.min(day, nextLastDay));
  return next;
}

function getNominalPaymentDate(year, monthIndex, requestedDay) {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const day = clamp(Math.round(toNumber(requestedDay, 1)) || 1, 1, lastDay);
  return new Date(year, monthIndex, day);
}

function getAdjustedPaymentDate(year, monthIndex, requestedDay, minDate = null) {
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const nominal = getNominalPaymentDate(year, monthIndex, requestedDay);
  let day = nominal.getDate();
  const weekday = nominal.getDay();

  if (weekday === 6) {
    // Shanba: juma (1 kun oldin) yoki dushanba (2 kun keyin).
    // Oy boshida juma o'tgan oyga tushib qolsa, dushanba tanlanadi.
    day = day > 1 ? day - 1 : day + 2;
  } else if (weekday === 0) {
    // Yakshanba: dushanba (1 kun keyin) yoki juma (2 kun oldin).
    // Oy oxirida dushanba keyingi oyga tushib qolsa, juma tanlanadi.
    day = day < lastDay ? day + 1 : day - 2;
  }

  const adjusted = new Date(year, monthIndex, day);

  // Birinchi to'lov uchun: agar dam olish kuni sabab sana o'tgan kunga
  // tushib qolsa, keyingi ish kunini tanlaymiz.
  if (minDate && adjusted < minDate) {
    const forward = new Date(year, monthIndex, nominal.getDate());
    while (forward < minDate || forward.getDay() === 0 || forward.getDay() === 6) {
      forward.setDate(forward.getDate() + 1);
    }
    return forward;
  }

  return adjusted;
}

function buildPaymentDates(count, startDate) {
  const start = startOfDay(startDate);
  const startDay = start.getDate();
  const minFirst = todayStart();
  const dates = [];

  for (let index = 0; index < count; index += 1) {
    const target = new Date(start.getFullYear(), start.getMonth() + index, 1);
    const nominal = getNominalPaymentDate(target.getFullYear(), target.getMonth(), startDay);
    const date = getAdjustedPaymentDate(
      target.getFullYear(),
      target.getMonth(),
      startDay,
      index === 0 ? minFirst : null
    );
    dates.push({ date, nominal });
  }

  return dates;
}

function updateFirstPaymentHint() {
  if (!els.firstPaymentDateHint) return;
  const start = parseISODate(state.firstPaymentDate);
  if (!start) {
    els.firstPaymentDateHint.textContent = "To'lov sanasini tanlang. O'tgan sanalar tanlanmaydi.";
    return;
  }

  const firstDate = getAdjustedPaymentDate(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
    todayStart()
  );
  const nominalText = `${formatDate(start)} (${weekdayName(start)})`;
  const actualText = `${formatDate(firstDate)} (${weekdayName(firstDate)})`;

  if (nominalText !== actualText) {
    els.firstPaymentDateHint.textContent = `Tanlangan sana: ${nominalText}. To'lov ${actualText} ga o'tkaziladi.`;
  } else {
    els.firstPaymentDateHint.textContent = `Birinchi to'lov: ${actualText}. O'tgan sanalar tanlanmaydi.`;
  }
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/* ---------- Persistence ---------- */

function loadState() {
  const base = createDefaultState();
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
  } catch {
    saved = null;
  }
  if (!saved || typeof saved !== "object") return base;

  const totalAmount = Math.max(0, toNumber(saved.totalAmount, DEFAULTS.totalAmount));
  const downPayment = Math.max(0, toNumber(saved.downPayment, DEFAULTS.downPayment));
  const annualRate = clamp(toNumber(saved.annualRate, DEFAULTS.annualRate), 0, 100);
  const termMonths = clamp(Math.round(toNumber(saved.termMonths, DEFAULTS.termMonths)), 1, 600);
  const recurringExtra = Math.max(0, toNumber(saved.recurringExtra, DEFAULTS.recurringExtra));

  const extraOverrides = {};
  if (saved.extraOverrides && typeof saved.extraOverrides === "object") {
    for (const [key, value] of Object.entries(saved.extraOverrides)) {
      const month = Number(key);
      if (!Number.isInteger(month) || month < 1 || month > 600) continue;
      extraOverrides[month] = Math.max(0, toNumber(value, 0));
    }
  }

  let firstPaymentDate;
  const savedStart = parseISODate(saved.firstPaymentDate);
  if (savedStart) {
    const today = todayStart();
    const normalized = savedStart < today ? rollForwardDate(savedStart, today) : startOfDay(savedStart);
    firstPaymentDate = toISODate(normalized);
  } else {
    // Eski versiyadagi "to'lov kuni" qiymatini yangi sanaga ko'chiramiz.
    const legacyDay = clamp(Math.round(toNumber(saved.paymentDay, 5)), 1, 31);
    firstPaymentDate = toISODate(getDefaultFirstPaymentDate(legacyDay));
  }

  return { totalAmount, downPayment, annualRate, termMonths, firstPaymentDate, recurringExtra, extraOverrides };
}

function persistNow() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        totalAmount: state.totalAmount,
        downPayment: state.downPayment,
        annualRate: state.annualRate,
        termMonths: state.termMonths,
        firstPaymentDate: state.firstPaymentDate,
        recurringExtra: state.recurringExtra,
        extraOverrides: state.extraOverrides,
      })
    );
  } catch {
    /* localStorage mavjud bo'lmasa ham sayt ishlayveradi */
  }
}

function persistSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 260);
}

/* ---------- Validation ---------- */

function validate() {
  const errors = {};

  if (!(state.totalAmount > 0)) {
    errors.totalAmount = "Umumiy summani 0 dan katta kiriting.";
  }
  if (state.totalAmount > 0 && state.downPayment >= state.totalAmount) {
    errors.downPayment = "Boshlang'ich to'lov umumiy summadan kichik bo'lishi kerak.";
  }
  if (!(state.annualRate >= 0 && state.annualRate <= 100)) {
    errors.annualRate = "Yillik foizni 0–100% oralig'ida kiriting.";
  }
  if (!(Number.isInteger(state.termMonths) && state.termMonths >= 1 && state.termMonths <= 600)) {
    errors.termMonths = "Muddatni 1–600 oy oralig'ida kiriting.";
  }
  const startDate = parseISODate(state.firstPaymentDate);
  if (!startDate) {
    errors.firstPaymentDate = "Birinchi to'lov sanasini tanlang.";
  } else if (startDate < todayStart()) {
    errors.firstPaymentDate = "O'tgan sanani tanlash mumkin emas.";
  }
  if (!(state.recurringExtra >= 0)) {
    errors.recurringExtra = "Qo'shimcha summa manfiy bo'lishi mumkin emas.";
  }

  document.querySelectorAll(".field[data-field]").forEach((field) => {
    const key = field.dataset.field;
    const error = errors[key] || "";
    field.classList.toggle("has-error", Boolean(error));
    const errorEl = field.querySelector(".field-error");
    if (errorEl) errorEl.textContent = error;
  });

  return Object.keys(errors).length === 0;
}

/* ---------- Calculation ---------- */

function getExtraForMonth(month) {
  if (hasOwn(state.extraOverrides, month)) {
    return Math.max(0, toNumber(state.extraOverrides[month], 0));
  }
  return Math.max(0, state.recurringExtra);
}

function simulate(principal, monthlyRate, termMonths, payment, extraForMonth) {
  const rows = [];
  let balance = principal;
  let totalInterest = 0;
  let totalPaid = 0;
  let totalExtra = 0;
  let totalBase = 0;
  let totalPrincipal = 0;

  for (let month = 1; month <= termMonths && balance > 0.005; month += 1) {
    const interest = balance * monthlyRate;
    let principalPart = payment - interest;
    if (!Number.isFinite(principalPart) || principalPart < 0) principalPart = 0;
    if (principalPart > balance) principalPart = balance;

    const basePayment = principalPart + interest;
    let extra = extraForMonth(month);
    if (!Number.isFinite(extra) || extra < 0) extra = 0;
    const maxExtra = Math.max(0, balance - principalPart);
    if (extra > maxExtra) extra = maxExtra;

    const principalPaid = principalPart + extra;
    balance = Math.max(0, balance - principalPaid);

    const row = {
      month,
      basePayment,
      interest,
      principal: principalPart,
      extra,
      total: basePayment + extra,
      balance,
    };
    rows.push(row);

    totalInterest += interest;
    totalPaid += row.total;
    totalExtra += extra;
    totalBase += basePayment;
    totalPrincipal += principalPart;

    if (balance <= 0.005) break;
  }

  return {
    rows,
    totalInterest,
    totalPaid,
    totalExtra,
    totalBase,
    totalPrincipal,
    months: rows.length,
  };
}

function computeResult() {
  const principal = Math.max(0, state.totalAmount - state.downPayment);
  const term = Math.max(1, Math.round(state.termMonths));
  const monthlyRate = state.annualRate / 100 / 12;

  let payment = 0;
  if (principal > 0) {
    if (monthlyRate <= 0) {
      payment = principal / term;
    } else {
      payment = (principal * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -term));
    }
  }

  const actual = simulate(principal, monthlyRate, term, payment, getExtraForMonth);
  const baseline = simulate(principal, monthlyRate, term, payment, () => 0);

  const startDate = parseISODate(state.firstPaymentDate) || getDefaultFirstPaymentDate();
  const paymentDates = buildPaymentDates(actual.rows.length, startDate);
  actual.rows.forEach((row, index) => {
    row.date = paymentDates[index].date;
    row.nominalDate = paymentDates[index].nominal;
  });

  return { principal, term, monthlyRate, payment, actual, baseline };
}

/* ---------- Preview ---------- */

function updatePreview() {
  const loan = Math.max(0, state.totalAmount - state.downPayment);
  els.loanPreview.textContent = `${formatMoney(loan)} so'm`;

  if (state.totalAmount > 0) {
    const loanShare = (loan / state.totalAmount) * 100;
    const downShare = (state.downPayment / state.totalAmount) * 100;
    els.loanShare.textContent = `${formatPct(loanShare)} kredit`;
    els.downPaymentHint.textContent = `${formatPct(downShare)} • kredit ${formatMoney(loan)} so'm`;
  } else {
    els.loanShare.textContent = "—";
    els.downPaymentHint.textContent = "—";
  }

  updateFirstPaymentHint();
}

/* ---------- Summary ---------- */

function renderSummary(result) {
  const recurring = Math.max(0, state.recurringExtra);
  const monthlyTotal = result.payment + recurring;

  els.monthlyPayment.textContent = formatMoney(monthlyTotal);
  if (recurring > 0) {
    els.monthlyNote.textContent = `${formatMoney(result.payment)} so'm asosiy + ${formatMoney(recurring)} so'm davriy qo'shimcha`;
  } else if (result.actual.totalExtra > 0.5) {
    els.monthlyNote.textContent = `${formatMoney(result.payment)} so'm asosiy annuitet • jadvalda qo'shimcha bor`;
  } else {
    els.monthlyNote.textContent = `${formatMoney(result.payment)} so'm asosiy annuitet to'lovi`;
  }

  els.summaryTerm.textContent = `${result.actual.months} oy`;
  const firstPayment = result.actual.rows[0] ? result.actual.rows[0].date : null;
  const lastPayment = result.actual.rows.length
    ? result.actual.rows[result.actual.rows.length - 1].date
    : null;
  els.summaryTerm.title =
    firstPayment && lastPayment
      ? `To'lovlar: ${formatDate(firstPayment)} — ${formatDate(lastPayment)} (${result.actual.months} oy)`
      : `Amaldagi to'lov muddati: ${result.actual.months} oy`;

  els.statPrincipal.textContent = `${formatMoney(result.principal)} so'm`;
  els.statInterest.textContent = `${formatMoney(result.actual.totalInterest)} so'm`;
  els.statTotal.textContent = `${formatMoney(result.actual.totalPaid)} so'm`;

  const principalShare =
    result.actual.totalPaid > 0 ? (result.principal / result.actual.totalPaid) * 100 : 0;
  els.donut.style.setProperty("--principal-share", `${principalShare.toFixed(2)}%`);
  els.donutValue.textContent = `${Math.round(principalShare)}%`;

  const savedInterest = Math.max(0, result.baseline.totalInterest - result.actual.totalInterest);
  const savedMonths = Math.max(0, result.baseline.months - result.actual.months);
  const hasExtra = result.actual.totalExtra > 0.5;

  els.savingsCard.classList.toggle("is-empty", !hasExtra);
  if (hasExtra) {
    els.savingsTitle.textContent = "Tejangan foiz va muddat";
    els.savingsAmount.textContent =
      savedInterest > 0.5 ? `−${formatMoney(savedInterest)} so'm` : "0 so'm";
    els.savingsTerm.textContent = savedMonths > 0 ? `−${savedMonths} oy` : "0 oy";
    els.savingsHint.textContent = `Jami ${formatMoney(result.actual.totalExtra)} so'm qo'shimcha to'lov kiritilgan.`;
  } else {
    els.savingsTitle.textContent = "Qo'shimcha to'lov kiritilmagan";
    els.savingsAmount.textContent = "0 so'm";
    els.savingsTerm.textContent = "0 oy";
    els.savingsHint.textContent = "Jadvaldagi kataklarni o'zgartirib, tejashni hisoblang.";
  }

  els.rowCount.textContent =
    savedMonths > 0
      ? `${result.actual.months} / ${result.baseline.months} oy`
      : `${result.actual.months} oy`;

  els.tableFootMeta.textContent = `Birinchi to'lov: ${firstPayment ? formatDate(firstPayment) : "—"} • Amaldagi muddat: ${result.actual.months} oy • Qo'shimcha: ${formatMoney(result.actual.totalExtra)} so'm`;
  els.printMeta.textContent = `Kredit: ${formatMoney(result.principal)} so'm • Yillik foiz: ${formatPct(state.annualRate)} • Muddat: ${result.term} oy • Birinchi to'lov: ${firstPayment ? formatDate(firstPayment) : "—"} • Boshlang'ich to'lov: ${formatMoney(state.downPayment)} so'm • Davriy qo'shimcha: ${formatMoney(state.recurringExtra)} so'm • Jami foiz: ${formatMoney(result.actual.totalInterest)} so'm • Jami to'lov: ${formatMoney(result.actual.totalPaid)} so'm`;
}

/* ---------- Chart ---------- */

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, height / 2, width / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function renderChart(result) {
  const canvas = els.chart;
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;

  const width = rect.width;
  const height = rect.height;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const padding = { top: 18, right: 14, bottom: 28, left: 56 };
  const plotWidth = Math.max(10, width - padding.left - padding.right);
  const plotHeight = Math.max(10, height - padding.top - padding.bottom);
  const maxBalance = Math.max(1, result.principal);
  const maxMonth = Math.max(1, result.baseline.months || result.term);

  const x = (month) => padding.left + (month / maxMonth) * plotWidth;
  const y = (balance) => padding.top + (1 - balance / maxBalance) * plotHeight;
  const font = '600 10px "Segoe UI", Arial, sans-serif';

  /* Grid va Y o'qi */
  for (let i = 0; i <= 4; i += 1) {
    const value = (maxBalance * i) / 4;
    const yy = y(value);
    ctx.beginPath();
    ctx.moveTo(padding.left, yy);
    ctx.lineTo(width - padding.right, yy);
    ctx.strokeStyle = i === 0 ? "#d7e7f4" : "#eaf3fb";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#8298ad";
    ctx.font = font;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(formatCompact(value), padding.left - 8, yy);
  }

  /* X o'qi */
  for (let i = 0; i <= 4; i += 1) {
    const month = Math.round((maxMonth * i) / 4);
    const xx = x(month);
    ctx.fillStyle = "#8298ad";
    ctx.font = font;
    ctx.textAlign = i === 0 ? "left" : i === 4 ? "right" : "center";
    ctx.textBaseline = "top";
    ctx.fillText(i === 4 ? `${month} oy` : String(month), xx, height - padding.bottom + 9);
  }

  /* Qo'shimcha to'lovsiz chiziq */
  ctx.beginPath();
  ctx.moveTo(x(0), y(result.principal));
  result.baseline.rows.forEach((row) => ctx.lineTo(x(row.month), y(row.balance)));
  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = "rgba(129, 150, 170, 0.7)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);

  /* Qo'shimcha to'lov bilan maydon */
  const actualRows = result.actual.rows;
  if (actualRows.length) {
    ctx.beginPath();
    ctx.moveTo(x(0), y(result.principal));
    actualRows.forEach((row) => ctx.lineTo(x(row.month), y(row.balance)));
    const lastMonth = actualRows[actualRows.length - 1].month;
    ctx.lineTo(x(lastMonth), y(0));
    ctx.lineTo(x(0), y(0));
    ctx.closePath();

    const areaGradient = ctx.createLinearGradient(0, padding.top, 0, height - padding.bottom);
    areaGradient.addColorStop(0, "rgba(15, 169, 104, 0.24)");
    areaGradient.addColorStop(0.72, "rgba(20, 120, 201, 0.08)");
    areaGradient.addColorStop(1, "rgba(20, 120, 201, 0.01)");
    ctx.fillStyle = areaGradient;
    ctx.fill();

    /* Qo'shimcha to'lov bilan chiziq */
    ctx.beginPath();
    ctx.moveTo(x(0), y(result.principal));
    actualRows.forEach((row) => ctx.lineTo(x(row.month), y(row.balance)));
    const lineGradient = ctx.createLinearGradient(padding.left, 0, width - padding.right, 0);
    lineGradient.addColorStop(0, "#1478c9");
    lineGradient.addColorStop(0.62, "#0e9a82");
    lineGradient.addColorStop(1, "#0fa968");
    ctx.strokeStyle = lineGradient;
    ctx.lineWidth = 2.6;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();

    /* Yakunlanish nuqtasi va yorlig'i */
    if (lastMonth < maxMonth) {
      const xx = x(lastMonth);
      ctx.beginPath();
      ctx.moveTo(xx, padding.top);
      ctx.lineTo(xx, height - padding.bottom);
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = "rgba(15, 169, 104, 0.32)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);

      const label = `${lastMonth}-oyda yakun`;
      ctx.font = '700 9.5px "Segoe UI", Arial, sans-serif';
      const textWidth = ctx.measureText(label).width;
      const labelWidth = textWidth + 14;
      const labelX = clamp(xx - labelWidth / 2, padding.left, width - padding.right - labelWidth);
      roundedRect(ctx, labelX, padding.top + 1, labelWidth, 18, 9);
      ctx.fillStyle = "#e9faf2";
      ctx.fill();
      ctx.fillStyle = "#087a4b";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, labelX + 7, padding.top + 10.5);
    }

    const last = actualRows[actualRows.length - 1];
    const endX = x(last.month);
    const endY = y(last.balance);
    ctx.beginPath();
    ctx.arc(endX, endY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#0fa968";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }
}

/* ---------- Schedule ---------- */

function createRow() {
  const tr = document.createElement("tr");
  tr.innerHTML = `
    <td><span class="month-pill"></span></td>
    <td class="cell-date"><span class="date-main"></span><span class="date-weekday"></span></td>
    <td class="num cell-base"></td>
    <td class="num cell-interest"></td>
    <td class="num cell-principal"></td>
    <td class="num extra-cell">
      <input class="extra-input" type="text" inputmode="numeric" autocomplete="off" placeholder="0" title="Qo'shimcha to'lovni o'zgartirish" aria-label="Qo'shimcha to'lov" />
    </td>
    <td class="num cell-total"></td>
    <td class="num cell-balance"></td>
  `;
  tr._cells = {
    month: tr.querySelector(".month-pill"),
    dateCell: tr.querySelector(".cell-date"),
    dateMain: tr.querySelector(".date-main"),
    dateWeekday: tr.querySelector(".date-weekday"),
    base: tr.querySelector(".cell-base"),
    interest: tr.querySelector(".cell-interest"),
    principal: tr.querySelector(".cell-principal"),
    extra: tr.querySelector(".extra-input"),
    total: tr.querySelector(".cell-total"),
    balance: tr.querySelector(".cell-balance"),
  };
  return tr;
}

function updateRow(tr, row, totalRows) {
  const cells = tr._cells;
  const isFocused = state.focusedMonth === row.month;
  const hasOverride = hasOwn(state.extraOverrides, row.month);
  const hasValue = row.extra > 0.5;

  cells.month.textContent = String(row.month);
  const startDate = parseISODate(state.firstPaymentDate);
  const requestedDay = startDate ? startDate.getDate() : row.date.getDate();
  const nominalDate = row.nominalDate || getNominalPaymentDate(
    row.date.getFullYear(),
    row.date.getMonth(),
    requestedDay
  );
  const isShifted = nominalDate.getTime() !== row.date.getTime();
  const isClamped = nominalDate.getDate() !== requestedDay;
  const isWeekend = nominalDate.getDay() === 0 || nominalDate.getDay() === 6;
  cells.dateMain.textContent = formatDate(row.date);
  cells.dateWeekday.textContent = weekdayName(row.date);
  cells.dateCell.classList.toggle("is-shifted", isShifted);

  if (isShifted) {
    let reason = "";
    if (isClamped && isWeekend) {
      reason = `Oy oxiri va dam olish kuni: ${formatDate(nominalDate)} (${weekdayName(nominalDate)}). `;
    } else if (isClamped) {
      reason = `Oy oxiri: ${formatDate(nominalDate)} (${weekdayName(nominalDate)}). `;
    } else if (isWeekend) {
      reason = `Dam olish kuni: ${formatDate(nominalDate)} (${weekdayName(nominalDate)}). `;
    }
    cells.dateCell.title = `${reason}To'lov sanasi: ${formatDate(row.date)} (${weekdayName(row.date)}).`;
  } else {
    cells.dateCell.title = `${formatDate(row.date)} (${weekdayName(row.date)})`;
  }
  cells.base.textContent = formatMoney(row.basePayment);
  cells.interest.textContent = formatMoney(row.interest);
  cells.principal.textContent = formatMoney(row.principal);
  cells.total.textContent = formatMoney(row.total);
  cells.balance.textContent = formatMoney(row.balance);

  cells.extra.dataset.month = String(row.month);
  cells.extra.setAttribute("aria-label", `${row.month}-oy uchun qo'shimcha to'lov`);
  cells.extra.classList.toggle("has-value", hasValue);
  cells.extra.classList.toggle("is-override", hasOverride);
  if (!isFocused) {
    cells.extra.value = hasValue || hasOverride ? formatMoney(row.extra) : "";
  }

  tr.classList.toggle("has-extra", hasValue);
  tr.classList.toggle("is-final", row.month === totalRows);
}

function renderSchedule(result) {
  const rows = result.actual.rows;
  const tbody = els.scheduleBody;

  while (tbody.children.length > rows.length) {
    tbody.lastElementChild.remove();
  }
  for (let i = 0; i < rows.length; i += 1) {
    let tr = tbody.children[i];
    if (!tr) {
      tr = createRow();
      tbody.appendChild(tr);
    }
    updateRow(tr, rows[i], rows.length);
  }
}

function renderTotals(result) {
  els.sumBase.textContent = formatMoney(result.actual.totalBase);
  els.sumInterest.textContent = formatMoney(result.actual.totalInterest);
  els.sumPrincipal.textContent = formatMoney(result.actual.totalPrincipal);
  els.sumExtra.textContent = formatMoney(result.actual.totalExtra);
  els.sumTotal.textContent = formatMoney(result.actual.totalPaid);
  els.sumBalance.textContent = "0";
}

/* ---------- Main update ---------- */

function updateAll() {
  updatePreview();
  if (!validate()) return false;

  const result = computeResult();
  lastResult = result;

  renderSummary(result);
  renderChart(result);
  renderSchedule(result);
  renderTotals(result);
  persistSoon();
  return true;
}

/* ---------- Toast / Excel ---------- */

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), 2400);
}

/* ZIP (store) — Excel faylini tashqi kutubxonasiz yaratish uchun. */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function zipStore(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  const stamp = dosDateTime(new Date());
  let offset = 0;

  files.forEach((file) => {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = typeof file.data === "string" ? encoder.encode(file.data) : file.data;
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, stamp.time, true);
    localView.setUint16(12, stamp.date, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, dataBytes.length, true);
    localView.setUint32(22, dataBytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    chunks.push(local, dataBytes);

    const entry = new Uint8Array(46 + nameBytes.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    entryView.setUint16(8, 0x0800, true);
    entryView.setUint16(10, 0, true);
    entryView.setUint16(12, stamp.time, true);
    entryView.setUint16(14, stamp.date, true);
    entryView.setUint32(16, crc, true);
    entryView.setUint32(20, dataBytes.length, true);
    entryView.setUint32(24, dataBytes.length, true);
    entryView.setUint16(28, nameBytes.length, true);
    entryView.setUint16(30, 0, true);
    entryView.setUint16(32, 0, true);
    entryView.setUint16(34, 0, true);
    entryView.setUint16(36, 0, true);
    entryView.setUint32(38, 0, true);
    entryView.setUint32(42, offset, true);
    entry.set(nameBytes, 46);

    central.push(entry);
    offset += local.length + dataBytes.length;
  });

  const centralOffset = offset;
  let centralSize = 0;
  central.forEach((entry) => {
    chunks.push(entry);
    centralSize += entry.length;
  });

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, central.length, true);
  endView.setUint16(10, central.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralOffset, true);
  endView.setUint16(20, 0, true);
  chunks.push(end);

  return new Blob(chunks, {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/* XLSX hujjati */

function escapeXml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&apos;";
    }
  });
}

function columnName(index) {
  let number = index;
  let name = "";
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
}

function cellRef(row, column) {
  return `${columnName(column)}${row}`;
}

function excelSerial(date) {
  const utc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((utc - Date.UTC(1899, 11, 30)) / 86400000);
}

function capitalize(value) {
  const text = String(value || "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

function buildSheetXml(result) {
  const rows = result.actual.rows;
  const headerRow = 9;
  const firstDataRow = 10;
  const lastDataRow = firstDataRow + Math.max(0, rows.length - 1);
  const totalsRow = lastDataRow + 1;
  const noteRow = totalsRow + 2;
  const merges = [];
  const sheetRows = [];

  const inline = (row, column, value, style) => ({
    ref: cellRef(row, column),
    type: "s",
    value,
    style,
  });
  const number = (row, column, value, style) => ({
    ref: cellRef(row, column),
    type: "n",
    value,
    style,
  });
  const dateCell = (row, column, value, style) => ({
    ref: cellRef(row, column),
    type: "d",
    value,
    style,
  });
  const empty = (row, column, style) => ({
    ref: cellRef(row, column),
    type: "empty",
    style,
  });

  function addRow(row, cells, height) {
    const content = cells
      .map((cell) => {
        if (cell.type === "s") {
          return `<c r="${cell.ref}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell.value)}</t></is></c>`;
        }
        if (cell.type === "n") {
          return `<c r="${cell.ref}" s="${cell.style}"><v>${cell.value}</v></c>`;
        }
        if (cell.type === "d") {
          return `<c r="${cell.ref}" s="${cell.style}"><v>${excelSerial(cell.value)}</v></c>`;
        }
        return `<c r="${cell.ref}" s="${cell.style}"/>`;
      })
      .join("");
    sheetRows.push(`<row r="${row}" ht="${height}" customHeight="1">${content}</row>`);
  }

  function merge(range) {
    merges.push(range);
  }

  // Sarlavha
  const titleCells = [];
  for (let column = 1; column <= 9; column += 1) {
    titleCells.push(
      column === 1 ? inline(1, 1, "KreditReja — kredit to'lov jadvali", 1) : empty(1, column, 1)
    );
  }
  addRow(1, titleCells, 26);
  merge("A1:I1");

  const subtitleCells = [];
  for (let column = 1; column <= 9; column += 1) {
    const text = column === 1
      ? `Hisoblangan: ${formatDate(new Date())} • Davriy qo'shimcha: ${formatMoney(state.recurringExtra)} so'm`
      : "";
    subtitleCells.push(column === 1 ? inline(2, 1, text, 2) : empty(2, column, 2));
  }
  addRow(2, subtitleCells, 18);
  merge("A2:I2");

  addRow(3, [], 7);

  // Kredit shartlari
  const firstPayment = rows[0] ? rows[0].date : null;
  const summaryRows = [
    ["Kredit summasi", Math.round(result.principal), "money", "Yillik foiz", state.annualRate / 100, "percent"],
    ["Boshlang'ich to'lov", Math.round(state.downPayment), "money", "Muddat", result.term, "term"],
    ["Birinchi to'lov", firstPayment, "date", "Amaldagi muddat", result.actual.months, "term"],
    ["Jami foiz", Math.round(result.actual.totalInterest), "money", "Jami to'lov", Math.round(result.actual.totalPaid), "money"],
  ];

  summaryRows.forEach(([labelOne, valueOne, typeOne, labelTwo, valueTwo, typeTwo], index) => {
    const row = 4 + index;
    const styleOne = typeOne === "money" ? 4 : typeOne === "percent" ? 5 : typeOne === "term" ? 6 : 7;
    const styleTwo = typeTwo === "money" ? 4 : typeTwo === "percent" ? 5 : typeTwo === "term" ? 6 : 7;
    const cells = [
      inline(row, 1, labelOne, 3),
      empty(row, 2, 3),
      typeOne === "date" ? dateCell(row, 3, valueOne, styleOne) : number(row, 3, valueOne, styleOne),
      empty(row, 4, styleOne),
      inline(row, 5, labelTwo, 3),
      empty(row, 6, 3),
      typeTwo === "date" ? dateCell(row, 7, valueTwo, styleTwo) : number(row, 7, valueTwo, styleTwo),
      empty(row, 8, styleTwo),
      empty(row, 9, 0),
    ];
    addRow(row, cells, 21);
    merge(`A${row}:B${row}`);
    merge(`C${row}:D${row}`);
    merge(`E${row}:F${row}`);
    merge(`G${row}:H${row}`);
  });

  addRow(8, [], 8);

  // Jadval sarlavhasi
  const headers = [
    "Oy",
    "To'lov sanasi",
    "Hafta kuni",
    "Oylik to'lov",
    "Foiz",
    "Asosiy qarz",
    "Qo'shimcha",
    "Jami to'lov",
    "Qoldiq",
  ];
  addRow(
    headerRow,
    headers.map((text, index) => inline(headerRow, index + 1, text, 8)),
    30
  );

  // Jadval qatorlari
  rows.forEach((row, index) => {
    const sheetRow = firstDataRow + index;
    const alternate = index % 2 === 1;
    const shifted = row.nominalDate && row.nominalDate.getTime() !== row.date.getTime();
    const monthStyle = alternate ? 14 : 9;
    const dateStyle = shifted ? (alternate ? 18 : 13) : (alternate ? 16 : 11);
    const weekdayStyle = alternate ? 17 : 12;
    const moneyStyle = alternate ? 15 : 10;
    const extraStyle = alternate ? 23 : 22;

    addRow(
      sheetRow,
      [
        number(sheetRow, 1, row.month, monthStyle),
        dateCell(sheetRow, 2, row.date, dateStyle),
        inline(sheetRow, 3, capitalize(weekdayName(row.date)), weekdayStyle),
        number(sheetRow, 4, Math.round(row.basePayment), moneyStyle),
        number(sheetRow, 5, Math.round(row.interest), moneyStyle),
        number(sheetRow, 6, Math.round(row.principal), moneyStyle),
        number(sheetRow, 7, Math.round(row.extra), extraStyle),
        number(sheetRow, 8, Math.round(row.total), moneyStyle),
        number(sheetRow, 9, Math.round(row.balance), moneyStyle),
      ],
      18
    );
  });

  // Jami
  addRow(
    totalsRow,
    [
      inline(totalsRow, 1, "JAMI", 19),
      empty(totalsRow, 2, 19),
      empty(totalsRow, 3, 19),
      number(totalsRow, 4, Math.round(result.actual.totalBase), 20),
      number(totalsRow, 5, Math.round(result.actual.totalInterest), 20),
      number(totalsRow, 6, Math.round(result.actual.totalPrincipal), 20),
      number(totalsRow, 7, Math.round(result.actual.totalExtra), 20),
      number(totalsRow, 8, Math.round(result.actual.totalPaid), 20),
      number(totalsRow, 9, 0, 20),
    ],
    22
  );
  merge(`A${totalsRow}:C${totalsRow}`);

  // Izoh
  const noteCells = [];
  for (let column = 1; column <= 9; column += 1) {
    const text = column === 1
      ? "Izoh: shanba va yakshanba kunlari eng yaqin ish kuniga o'tkazilgan. Yashil sanalar — o'zgartirilgan to'lov sanalari."
      : "";
    noteCells.push(column === 1 ? inline(noteRow, 1, text, 21) : empty(noteRow, column, 21));
  }
  addRow(noteRow, noteCells, 24);
  merge(`A${noteRow}:I${noteRow}`);

  const columns = [
    [1, 6.5],
    [2, 14],
    [3, 12],
    [4, 16.5],
    [5, 16.5],
    [6, 16.5],
    [7, 16.5],
    [8, 16.5],
    [9, 18],
  ];

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:I${noteRow}"/>
  <sheetViews>
    <sheetView showGridLines="0" tabSelected="1" workbookViewId="0">
      <pane ySplit="${headerRow}" topLeftCell="A${firstDataRow}" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A${firstDataRow}" sqref="A${firstDataRow}"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${columns.map(([index, width]) => `<col min="${index}" max="${index}" width="${width}" customWidth="1"/>`).join("")}</cols>
  <sheetData>${sheetRows.join("")}</sheetData>
  <mergeCells count="${merges.length}">${merges.map((range) => `<mergeCell ref="${range}"/>`).join("")}</mergeCells>
  <pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

function buildStylesXml() {
  const currency = "#,##0&quot; so'm&quot;";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="4">
    <numFmt numFmtId="164" formatCode="${currency}"/>
    <numFmt numFmtId="165" formatCode="DD.MM.YYYY"/>
    <numFmt numFmtId="166" formatCode="0&quot; oy&quot;"/>
    <numFmt numFmtId="167" formatCode="0.0%"/>
  </numFmts>
  <fonts count="10">
    <font><sz val="11"/><color rgb="FF1E293B"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="16"/><color rgb="FF0A4F86"/><name val="Calibri"/><family val="2"/></font>
    <font><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF0A4F86"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
    <font><sz val="10"/><color rgb="FF15803D"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F3D5C"/><name val="Calibri"/><family val="2"/></font>
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>
    <font><i/><sz val="9"/><color rgb="FF64748B"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEAF4FE"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0A4F86"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF5F9FD"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F7EF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"><color rgb="FFD7E3EF"/></left><right style="thin"><color rgb="FFD7E3EF"/></right><top style="thin"><color rgb="FFD7E3EF"/></top><bottom style="thin"><color rgb="FFD7E3EF"/></bottom><diagonal/></border>
    <border><left style="thin"><color rgb="FFD7E3EF"/></left><right style="thin"><color rgb="FFD7E3EF"/></right><top style="medium"><color rgb="FF0A4F86"/></top><bottom style="thin"><color rgb="FFD7E3EF"/></bottom><diagonal/></border>
    <border><left style="thin"><color rgb="FFD7E3EF"/></left><right style="thin"><color rgb="FFD7E3EF"/></right><top style="thin"><color rgb="FFD7E3EF"/></top><bottom style="medium"><color rgb="FF0A4F86"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="24">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="8" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="167" fontId="8" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="166" fontId="8" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="8" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="7" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="7" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="5" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="5" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="9" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="5" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  <dxfs count="0"/>
  <tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;
}

function buildWorkbookBlob(result) {
  const timestamp = new Date().toISOString();
  const sheetName = "To'lov jadvali";

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <fileVersion appName="xl" lastEdited="7" lowestEdited="7" rupBuild="23426"/>
  <workbookPr defaultThemeVersion="166925"/>
  <bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="14400"/></bookViews>
  <sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets>
  <definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'To''lov jadvali'!$1:$9</definedName></definedNames>
  <calcPr calcId="191029"/>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>Kredit to'lov jadvali</dc:title>
  <dc:creator>KreditReja</dc:creator>
  <cp:lastModifiedBy>KreditReja</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${timestamp}</dcterms:modified>
</cp:coreProperties>`;

  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>KreditReja</Application>
  <DocSecurity>0</DocSecurity>
  <ScaleCrop>false</ScaleCrop>
  <HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant></vt:vector></HeadingPairs>
  <TitlesOfParts><vt:vector size="1" baseType="lpstr"><vt:lpstr>${sheetName}</vt:lpstr></vt:vector></TitlesOfParts>
  <Company></Company>
  <LinksUpToDate>false</LinksUpToDate>
  <SharedDoc>false</SharedDoc>
  <HyperlinksChanged>false</HyperlinksChanged>
  <AppVersion>1.0</AppVersion>
</Properties>`;

  return zipStore([
    { name: "[Content_Types].xml", data: contentTypesXml },
    { name: "_rels/.rels", data: rootRelsXml },
    { name: "docProps/app.xml", data: appXml },
    { name: "docProps/core.xml", data: coreXml },
    { name: "xl/workbook.xml", data: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", data: workbookRelsXml },
    { name: "xl/styles.xml", data: buildStylesXml() },
    { name: "xl/worksheets/sheet1.xml", data: buildSheetXml(result) },
  ]);
}

function downloadSchedule() {
  if (!validate()) {
    showToast("Avval ma'lumotlarni to'g'rilang");
    return;
  }
  if (!lastResult) return;

  const blob = buildWorkbookBlob(lastResult);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `kredit-jadvali-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  showToast("Jadval Excel faylida yuklab olindi");
}

/* ---------- UI sync ---------- */

function syncInputs() {
  els.totalAmount.value = formatMoney(state.totalAmount);
  els.downPayment.value = formatMoney(state.downPayment);
  els.annualRate.value = formatRate(state.annualRate);
  els.termMonths.value = String(state.termMonths);
  const minDate = toISODate(todayStart());
  els.firstPaymentDate.min = minDate;
  els.firstPaymentDate.value = state.firstPaymentDate || minDate;
  els.recurringExtra.value = formatMoney(state.recurringExtra);
  syncTermChips();
}

function syncTermChips() {
  document.querySelectorAll("[data-term]").forEach((button) => {
    button.classList.toggle("is-active", Number(button.dataset.term) === state.termMonths);
  });
}

function queueFormUpdate() {
  clearTimeout(formTimer);
  formTimer = setTimeout(() => {
    formTimer = 0;
    updateAll();
  }, 150);
}

function queueTableUpdate() {
  if (tableRaf) return;
  tableRaf = requestAnimationFrame(() => {
    tableRaf = 0;
    updateAll();
  });
}

/* ---------- Input bindings ---------- */

function bindAmountField(input, key) {
  input.addEventListener("focus", () => {
    input.value = String(Math.round(toNumber(state[key])));
    requestAnimationFrame(() => input.select());
  });

  input.addEventListener("input", () => {
    const raw = input.value.replace(/\D/g, "");
    if (raw !== input.value) input.value = raw;
    state[key] = raw === "" ? 0 : Number(raw);
    updatePreview();
    queueFormUpdate();
  });

  input.addEventListener("blur", () => {
    input.value = formatMoney(state[key]);
    updatePreview();
    updateAll();
  });
}

function bindRateField() {
  els.annualRate.addEventListener("focus", () => {
    els.annualRate.value = formatRate(state.annualRate);
    requestAnimationFrame(() => els.annualRate.select());
  });

  els.annualRate.addEventListener("input", () => {
    const cleaned = els.annualRate.value.replace(/[^\d.,]/g, "");
    if (cleaned !== els.annualRate.value) els.annualRate.value = cleaned;
    state.annualRate = parseRate(cleaned);
    updatePreview();
    queueFormUpdate();
  });

  els.annualRate.addEventListener("blur", () => {
    state.annualRate = clamp(toNumber(state.annualRate), 0, 100);
    els.annualRate.value = formatRate(state.annualRate);
    updateAll();
  });
}

function bindTermField() {
  els.termMonths.addEventListener("focus", () => {
    els.termMonths.value = String(state.termMonths);
    requestAnimationFrame(() => els.termMonths.select());
  });

  els.termMonths.addEventListener("input", () => {
    const raw = els.termMonths.value.replace(/\D/g, "");
    if (raw !== els.termMonths.value) els.termMonths.value = raw;
    state.termMonths = raw === "" ? 0 : Number(raw);
    syncTermChips();
    updatePreview();
    queueFormUpdate();
  });

  els.termMonths.addEventListener("blur", () => {
    state.termMonths = clamp(Math.round(toNumber(state.termMonths)) || 1, 1, 600);
    els.termMonths.value = String(state.termMonths);
    syncTermChips();
    updateAll();
  });
}

function bindFirstPaymentDateField() {
  const input = els.firstPaymentDate;

  const syncFromInput = (commit) => {
    const minDate = toISODate(todayStart());
    input.min = minDate;
    if (input.value && input.value < minDate) {
      input.value = minDate;
    }
    const parsed = parseISODate(input.value);
    state.firstPaymentDate = parsed ? toISODate(parsed) : "";
    updateFirstPaymentHint();
    if (commit) {
      clearTimeout(formTimer);
      formTimer = 0;
      updateAll();
    } else {
      queueFormUpdate();
    }
  };

  input.addEventListener("focus", () => {
    input.min = toISODate(todayStart());
  });
  input.addEventListener("input", () => syncFromInput(false));
  input.addEventListener("change", () => syncFromInput(true));
  input.addEventListener("blur", () => syncFromInput(true));
}

function bindTableEvents() {
  els.scheduleBody.addEventListener("focusin", (event) => {
    const input = event.target.closest(".extra-input");
    if (!input) return;
    const month = Number(input.dataset.month);
    if (!Number.isInteger(month) || month < 1) return;

    state.focusedMonth = month;
    input.value = input.value.replace(/\s/g, "");
    requestAnimationFrame(() => {
      if (state.focusedMonth === month) input.select();
    });
  });

  els.scheduleBody.addEventListener("input", (event) => {
    const input = event.target.closest(".extra-input");
    if (!input) return;
    const month = Number(input.dataset.month);
    if (!Number.isInteger(month) || month < 1) return;

    const raw = input.value.replace(/\D/g, "");
    if (raw !== input.value) input.value = raw;
    state.extraOverrides[month] = raw === "" ? 0 : Number(raw);
    queueTableUpdate();
  });

  els.scheduleBody.addEventListener("focusout", (event) => {
    const input = event.target.closest(".extra-input");
    if (!input) return;

    state.focusedMonth = null;
    if (tableRaf) {
      cancelAnimationFrame(tableRaf);
      tableRaf = 0;
    }
    updateAll();
  });

  els.scheduleBody.addEventListener("keydown", (event) => {
    if (!event.target.classList.contains("extra-input")) return;

    if (event.key === "Enter") {
      event.preventDefault();
      event.target.blur();
    }

    if (event.key === "Escape") {
      const month = Number(event.target.dataset.month);
      delete state.extraOverrides[month];
      event.target.value = formatMoney(getExtraForMonth(month));
      event.target.blur();
    }
  });
}

/* ---------- Actions ---------- */

function clearExtras() {
  state.extraOverrides = {};
  state.recurringExtra = 0;
  state.focusedMonth = null;
  els.recurringExtra.value = "0";
  updateAll();
  showToast("Qo'shimcha to'lovlar tozalandi");
}

function resetAll() {
  const confirmed = window.confirm(
    "Barcha kiritilgan ma'lumotlar va qo'shimcha to'lovlar tozalansinmi?"
  );
  if (!confirmed) return;

  state = createDefaultState();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
  state.focusedMonth = null;
  syncInputs();
  updatePreview();
  updateAll();
  showToast("Ma'lumotlar tozalandi");
}

/* ---------- Events ---------- */

function bindEvents() {
  bindAmountField(els.totalAmount, "totalAmount");
  bindAmountField(els.downPayment, "downPayment");
  bindAmountField(els.recurringExtra, "recurringExtra");
  bindRateField();
  bindTermField();
  bindFirstPaymentDateField();
  bindTableEvents();

  document.querySelectorAll("[data-term]").forEach((button) => {
    button.addEventListener("click", () => {
      state.termMonths = clamp(Number(button.dataset.term), 1, 600);
      els.termMonths.value = String(state.termMonths);
      syncTermChips();
      updateAll();
    });
  });

  document.querySelectorAll("[data-down-pct]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!(state.totalAmount > 0)) {
        showToast("Avval umumiy summani kiriting");
        return;
      }
      const percent = Number(button.dataset.downPct);
      state.downPayment = Math.round((state.totalAmount * percent) / 100);
      els.downPayment.value = formatMoney(state.downPayment);
      updatePreview();
      updateAll();
    });
  });

  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(formTimer);
    const ok = updateAll();
    showToast(ok ? "Jadval yangilandi" : "Ma'lumotlarni tekshiring");
  });

  els.resetBtn.addEventListener("click", resetAll);
  els.clearExtrasBtn.addEventListener("click", clearExtras);
  els.printBtn.addEventListener("click", () => window.print());
  els.downloadBtn.addEventListener("click", downloadSchedule);

  window.addEventListener("beforeunload", persistNow);
}

/* ---------- Init ---------- */

function init() {
  els.year.textContent = String(new Date().getFullYear());
  syncInputs();
  updatePreview();
  bindEvents();
  updateAll();

  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => {
      if (!lastResult) return;
      if (chartRaf) cancelAnimationFrame(chartRaf);
      chartRaf = requestAnimationFrame(() => {
        chartRaf = 0;
        renderChart(lastResult);
      });
    });
    observer.observe(els.chart.parentElement);
  }
}

init();


