"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

interface DonationRecord {
  receiptNo: string;
  name: string;
  phone: string;
  category: string;
  amount: number;
  utr: string;
  status: string;
  createdAt?: string;
  istTime: string;
  whatsappStatus: string;
  pdfGenerated: boolean;
  createdBy?: string;
}

function formatMoney(val: number): string {
  return "₹" + (Number(val) || 0).toLocaleString("en-IN");
}

function escapeHtml(val: unknown): string {
  return String(val == null ? "" : val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readLocalRecords(): DonationRecord[] {
  try {
    const raw = localStorage.getItem("avssp_records_v1");
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const PAGE_SIZE = 10;

export default function DonationListPage() {
  const [records, setRecords] = useState<DonationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [deletingNo, setDeletingNo] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const loadDonations = useCallback(async () => {
    setLoading(true);
    setError("");
    const local = readLocalRecords();
    try {
      const res = await fetch("/api/donations", { cache: "no-store" });
      if (!res.ok) {
        throw new Error("सर्व्हरवरून नोंदी लोड करता आल्या नाहीत.");
      }
      const data = (await res.json()) as { records?: DonationRecord[] };
      const remote = Array.isArray(data.records) ? data.records : [];
      const seen = new Set(remote.map((r) => r.receiptNo));
      const merged = [...remote];
      for (const item of local) {
        if (item && item.receiptNo && !seen.has(item.receiptNo)) {
          merged.push(item);
          seen.add(item.receiptNo);
        }
      }
      setRecords(merged);
    } catch (err) {
      if (local.length > 0) {
        setRecords(local);
      } else {
        setError(err instanceof Error ? err.message : "नोंदी लोड करताना त्रुटी आली.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDonations();
  }, [loadDonations]);

  const stats = useMemo(() => {
    const active = records.filter((r) => r.status !== "रद्द");
    const cancelled = records.length - active.length;
    const totalAmount = active.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const pdfCount = active.filter((r) => r.pdfGenerated).length;
    const waCount = active.filter((r) => r.whatsappStatus === "पाठवले").length;
    return {
      totalAmount,
      activeCount: active.length,
      cancelledCount: cancelled,
      pdfCount,
      waCount,
    };
  }, [records]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter === "active" && r.status === "रद्द") return false;
      if (statusFilter === "cancelled" && r.status !== "रद्द") return false;
      if (!q) return true;
      return (
        String(r.receiptNo || "").toLowerCase().includes(q) ||
        String(r.name || "").toLowerCase().includes(q) ||
        String(r.phone || "").toLowerCase().includes(q) ||
        String(r.utr || "").toLowerCase().includes(q) ||
        String(r.category || "").toLowerCase().includes(q)
      );
    });
  }, [records, query, statusFilter]);

  const filteredTotal = useMemo(
    () =>
      filtered
        .filter((r) => r.status !== "रद्द")
        .reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    [filtered]
  );

  const filteredAllTotal = useMemo(
    () => filtered.reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    [filtered]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage]
  );

  useEffect(() => {
    setPage(1);
  }, [query, statusFilter]);

  const handleDelete = useCallback(async (receiptNo: string) => {
    if (!window.confirm(`पावती ${receiptNo} कायमची हटवायची का?`)) return;
    setDeletingNo(receiptNo);
    setError("");
    try {
      const res = await fetch(`/api/donations/${encodeURIComponent(receiptNo)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "नोंद हटवता आली नाही.");
      }
      try {
        const local = readLocalRecords().filter((item) => item.receiptNo !== receiptNo);
        localStorage.setItem("avssp_records_v1", JSON.stringify(local));
      } catch {
        // ignore localStorage errors
      }
      setRecords((prev) => prev.filter((r) => r.receiptNo !== receiptNo));
    } catch (err) {
      setError(err instanceof Error ? err.message : "नोंद हटवताना त्रुटी आली.");
    } finally {
      setDeletingNo(null);
    }
  }, []);

  const handleDownloadExcel = useCallback(() => {
    const rowsHtml = filtered
      .map((r) => {
        const createdDisplay = r.createdAt
          ? new Date(r.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
          : "-";
        return (
          "<tr>" +
          `<td>${escapeHtml(r.receiptNo)}</td>` +
          `<td>${escapeHtml(r.name)}</td>` +
          `<td style="mso-number-format:'\\@'">${escapeHtml(r.phone)}</td>` +
          `<td>${escapeHtml(r.category)}</td>` +
          `<td>${Number(r.amount) || 0}</td>` +
          `<td style="mso-number-format:'\\@'">${escapeHtml(r.utr)}</td>` +
          `<td>${escapeHtml(r.istTime || "-")}</td>` +
          `<td>${escapeHtml(createdDisplay)}</td>` +
          `<td>${escapeHtml(r.status || "Online")}</td>` +
          `<td>${r.pdfGenerated ? "होय" : "नाही"}</td>` +
          `<td>${escapeHtml(r.whatsappStatus || "प्रलंबित")}</td>` +
          `<td>${escapeHtml(r.createdBy || "guest")}</td>` +
          "</tr>"
        );
      })
      .join("");

    const html =
      `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">` +
      `<head><meta charset="UTF-8"><style>` +
      `table{border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt}` +
      `th,td{border:1px solid #d1d5db;padding:6px 10px;text-align:left}` +
      `th{background:#731e25;color:#ffffff;font-weight:bold}` +
      `tfoot td{background:#fff6e5;font-weight:bold}` +
      `</style></head><body>` +
      `<table><thead><tr>` +
      `<th>पावती क्रमांक</th>` +
      `<th>देणगीदार नाव</th>` +
      `<th>मोबाइल</th>` +
      `<th>वर्गणी / देणगी</th>` +
      `<th>रक्कम (₹)</th>` +
      `<th>UTR / संदर्भ</th>` +
      `<th>पेमेंट दिनांक व वेळ (IST)</th>` +
      `<th>नोंद तयार वेळ</th>` +
      `<th>स्थिती</th>` +
      `<th>PDF तयार</th>` +
      `<th>WhatsApp स्थिती</th>` +
      `<th>तयार करणारा</th>` +
      `</tr></thead><tbody>${rowsHtml}</tbody>` +
      `<tfoot><tr>` +
      `<td colspan="4">एकूण रक्कम (${filtered.length} नोंदी)</td>` +
      `<td>${filteredAllTotal}</td>` +
      `<td colspan="7">पूर्ण रक्कम: ₹${filteredTotal.toLocaleString("en-IN")}</td>` +
      `</tr></tfoot></table></body></html>`;

    const blob = new Blob(["\uFEFF" + html], {
      type: "application/vnd.ms-excel;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `AVSSP-Donations-${dateTag}.xls`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, [filtered, filteredAllTotal, filteredTotal]);

  return (
    <>
      <header>
        <div className="brand">
          अखिल वैश्य सोनार संघ पुणे <span>• देणगी यादी</span>
        </div>
        <nav>
          <Link href="/" className="btn secondary" style={{ textDecoration: "none" }}>
            ← मुख्य पोर्टल
          </Link>
        </nav>
      </header>

      <main>
        <div className="row" style={{ marginBottom: 16 }}>
          <div>
            <span className="eyebrow">देणगी डॅशबोर्ड व यादी</span>
            <h1 style={{ margin: "6px 0 0", color: "#72282a" }}>सर्व देणगी नोंदी</h1>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn"
              onClick={handleDownloadExcel}
              disabled={filtered.length === 0}
            >
              ⬇ Excel डाउनलोड
            </button>
            <button type="button" className="btn secondary" onClick={loadDonations} disabled={loading}>
              {loading ? "लोड होत आहे..." : "↻ अद्ययावत करा"}
            </button>
          </div>
        </div>

        <section className="metrics" aria-label="सारांश आकडेवारी">
          <div className="metric">
            <small>एकूण देणगी रक्कम</small>
            <strong>{formatMoney(stats.totalAmount)}</strong>
          </div>
          <div className="metric">
            <small>पूर्ण पावत्या</small>
            <strong>{stats.activeCount}</strong>
          </div>
          <div className="metric">
            <small>रद्द नोंदी</small>
            <strong>{stats.cancelledCount}</strong>
          </div>
          <div className="metric">
            <small>PDF / WhatsApp</small>
            <strong>
              {stats.pdfCount} / {stats.waCount}
            </strong>
          </div>
        </section>

        <section className="card">
          <div className="row">
            <h2>देणगी यादी ({filtered.length})</h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span className="badge">पूर्ण एकूण रक्कम: {formatMoney(filteredTotal)}</span>
              <span className="badge pending">सर्व नोंदी एकूण: {formatMoney(filteredAllTotal)}</span>
            </div>
          </div>

          <div className="filters">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="पावती क्र., नाव, मोबाइल, प्रकार किंवा UTR शोधा..."
              aria-label="देणगी शोधा"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="स्थिती फिल्टर"
            >
              <option value="all">सर्व नोंदी</option>
              <option value="active">फक्त पूर्ण</option>
              <option value="cancelled">फक्त रद्द</option>
            </select>
          </div>

          {error && <p className="notice">{error}</p>}

          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>पावती क्रमांक</th>
                  <th>देणगीदार</th>
                  <th>मोबाइल</th>
                  <th>प्रकार</th>
                  <th>रक्कम</th>
                  <th>UTR / संदर्भ</th>
                  <th>वेळ (IST)</th>
                  <th>स्थिती</th>
                  <th>PDF / WhatsApp</th>
                  <th>क्रिया</th>
                </tr>
              </thead>
              <tbody>
                {loading && records.length === 0 ? (
                  <tr>
                    <td colSpan={10}>माहिती लोड होत आहे...</td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={10}>कोणत्याही देणगी नोंदी आढळल्या नाहीत.</td>
                  </tr>
                ) : (
                  paginated.map((r) => (
                    <tr key={r.receiptNo}>
                      <td>
                        <strong>{r.receiptNo}</strong>
                      </td>
                      <td>{r.name}</td>
                      <td>{r.phone}</td>
                      <td>{r.category}</td>
                      <td>
                        <strong>{formatMoney(r.amount)}</strong>
                      </td>
                      <td>{r.utr}</td>
                      <td>{r.istTime || "-"}</td>
                      <td>
                        <span className={`badge${r.status === "रद्द" ? " pending" : ""}`}>
                          {r.status || "Online"}
                        </span>
                      </td>
                      <td>
                        <small style={{ marginTop: 0 }}>
                          PDF: {r.pdfGenerated ? "होय" : "नाही"}
                        </small>
                        <small>WhatsApp: {r.whatsappStatus || "प्रलंबित"}</small>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn secondary"
                          style={{ padding: "6px 12px", fontSize: 12 }}
                          disabled={deletingNo === r.receiptNo}
                          onClick={() => handleDelete(r.receiptNo)}
                        >
                          {deletingNo === r.receiptNo ? "हटवत आहे..." : "हटवा"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filtered.length > 0 && (
                <tfoot>
                  <tr style={{ background: "#fff6e5", fontWeight: 700 }}>
                    <td colSpan={4}>एकूण रक्कम (Tally — {filtered.length} नोंदी)</td>
                    <td>
                      <strong>{formatMoney(filteredAllTotal)}</strong>
                      <small style={{ marginTop: 2, fontWeight: 500 }}>
                        पूर्ण: {formatMoney(filteredTotal)}
                      </small>
                    </td>
                    <td colSpan={5} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {filtered.length > 0 && (
            <div className="row" style={{ marginTop: 16 }}>
              <span className="muted" style={{ fontSize: 13 }}>
                पृष्ठ {currentPage} / {totalPages} ({(currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, filtered.length)} / {filtered.length} नोंदी)
              </span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: "8px 12px", fontSize: 13 }}
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  ← मागील
                </button>
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pNum) => (
                  <button
                    key={pNum}
                    type="button"
                    className={pNum === currentPage ? "btn" : "btn secondary"}
                    style={{ padding: "8px 12px", fontSize: 13 }}
                    onClick={() => setPage(pNum)}
                  >
                    {pNum}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: "8px 12px", fontSize: 13 }}
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  पुढील →
                </button>
              </div>
            </div>
          )}
        </section>
      </main>

      <footer>अखिल वैश्य सोनार संघ पुणे समन्वय महासंघ • देणगी यादी डॅशबोर्ड</footer>
    </>
  );
}
