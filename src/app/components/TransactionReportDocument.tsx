import React from "react";

export interface ExportTransaction {
  id: number | string;
  providerName?: string;
  customerName?: string;
  customerEmail?: string;
  eventType?: string;
  amount: number;
  commission?: number;
  netAmount?: number;
  status?: string;
  date?: string;
}

export interface TransactionReportSummary {
  totalCount: number;
  completedCount: number;
  pendingCount: number;
  cancelledCount: number;
  completedRevenue: number;
  completedCommission: number;
  totalVolume: number;
}

export const REPORT_WIDTH_PX = 1048;
export const REPORT_PAGE_HEIGHT_PX = 718;

export const formatEtbAmount = (value: unknown): string => {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `ETB ${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const formatReportDate = (value?: string): string => {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
};

export const formatGeneratedTimestamp = (date: Date): string => {
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const computeTransactionSummary = (
  transactions: ExportTransaction[]
): TransactionReportSummary => {
  let completedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let completedRevenue = 0;
  let completedCommission = 0;
  let totalVolume = 0;

  for (const tx of transactions) {
    const amount = Number.isFinite(Number(tx.amount)) ? Number(tx.amount) : 0;
    const commission = Number.isFinite(Number(tx.commission)) ? Number(tx.commission) : 0;
    const status = String(tx.status || "pending").toLowerCase();

    totalVolume += amount;
    if (status === "completed") {
      completedCount += 1;
      completedRevenue += amount;
      completedCommission += commission;
    } else if (status === "cancelled") {
      cancelledCount += 1;
    } else {
      pendingCount += 1;
    }
  }

  return {
    totalCount: transactions.length,
    completedCount,
    pendingCount,
    cancelledCount,
    completedRevenue,
    completedCommission,
    totalVolume,
  };
};

const getStatusBadgeStyle = (statusRaw?: string): { bg: string; fg: string; border: string; label: string } => {
  const normalized = String(statusRaw || "pending").toLowerCase();
  if (normalized === "completed") {
    return {
      bg: "#dcfce7",
      fg: "#166534",
      border: "#bbf7d0",
      label: "Completed",
    };
  }
  if (normalized === "cancelled") {
    return {
      bg: "#fee2e2",
      fg: "#991b1b",
      border: "#fecaca",
      label: "Cancelled",
    };
  }
  return {
    bg: "#fef3c7",
    fg: "#92400e",
    border: "#fde68a",
    label: normalized.charAt(0).toUpperCase() + normalized.slice(1),
  };
};

const BRAND_FONT = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

interface TransactionReportDocumentProps {
  transactions: ExportTransaction[];
  summary: TransactionReportSummary;
  generatedAt: Date;
  variant?: "full" | "page";
  pageNumber?: number;
  totalPages?: number;
  isContinuation?: boolean;
  includeCompactMeasurementProbe?: boolean;
}

const ReportBrandHeader: React.FC<{
  generatedAt: Date;
  totalCount: number;
  pageNumber?: number;
  totalPages?: number;
  compact?: boolean;
}> = ({ generatedAt, totalCount, pageNumber, totalPages, compact = false }) => (
  <div
    style={{
      borderBottom: "2px solid #e5e7eb",
      paddingBottom: compact ? "10px" : "14px",
      marginBottom: compact ? "12px" : "16px",
    }}
  >
    <div
      style={{
        height: "5px",
        width: "100%",
        background: "linear-gradient(90deg, #c8502e 0%, #2d7a4e 100%)",
        borderRadius: "3px",
        marginBottom: compact ? "10px" : "14px",
      }}
    />
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: "16px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <svg
          width={compact ? 30 : 38}
          height={compact ? 30 : 38}
          viewBox="0 0 40 40"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ flexShrink: 0 }}
        >
          <rect width="40" height="40" rx="10" fill="#c8502e" />
          <path
            d="M12 14C12 11.7909 13.7909 10 16 10H24C26.2091 10 28 11.7909 28 14V15H12V14Z"
            fill="#ffffff"
          />
          <rect x="10" y="17" width="20" height="3" rx="1.5" fill="#fde68a" />
          <path
            d="M12 22H28L26.5 29C26.2 30.2 25.1 31 23.8 31H16.2C14.9 31 13.8 30.2 13.5 29L12 22Z"
            fill="#ffffff"
          />
        </svg>
        <div>
          <div
            style={{
              fontSize: compact ? "16px" : "20px",
              fontWeight: 700,
              color: "#111827",
              lineHeight: 1.2,
              letterSpacing: "-0.01em",
            }}
          >
            CaterLink Transaction History Report{compact ? " (Continued)" : ""}
          </div>
          <div style={{ fontSize: "12px", color: "#4b5563", marginTop: "2px" }}>
            Ethiopian Catering Marketplace • Administrator Financial & Booking Statement
          </div>
        </div>
      </div>

      <div style={{ textAlign: "right", fontSize: "11px", color: "#4b5563", lineHeight: 1.5 }}>
        <div>
          <span style={{ fontWeight: 600, color: "#111827" }}>Generated:</span>{" "}
          {formatGeneratedTimestamp(generatedAt)}
        </div>
        <div>
          <span style={{ fontWeight: 600, color: "#111827" }}>Records:</span> {totalCount}{" "}
          {totalCount === 1 ? "transaction" : "transactions"}
          {pageNumber && totalPages ? ` • Page ${pageNumber} of ${totalPages}` : ""}
        </div>
      </div>
    </div>
  </div>
);

const SummaryStrip: React.FC<{ summary: TransactionReportSummary }> = ({ summary }) => {
  const cards = [
    {
      label: "Total Transactions",
      value: String(summary.totalCount),
      sub: `${summary.pendingCount} pending • ${summary.cancelledCount} cancelled`,
      accent: "#111827",
    },
    {
      label: "Completed Orders",
      value: String(summary.completedCount),
      sub:
        summary.totalCount > 0
          ? `${Math.round((summary.completedCount / summary.totalCount) * 100)}% completion rate`
          : "0% completion rate",
      accent: "#2d7a4e",
    },
    {
      label: "Completed Revenue",
      value: formatEtbAmount(summary.completedRevenue),
      sub: `Gross order value: ${formatEtbAmount(summary.totalVolume)}`,
      accent: "#c8502e",
    },
    {
      label: "Platform Commission",
      value: formatEtbAmount(summary.completedCommission),
      sub: "From completed bookings",
      accent: "#8b5e34",
    },
  ];

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
        gap: "12px",
        marginBottom: "16px",
      }}
    >
      {cards.map((card) => (
        <div
          key={card.label}
          style={{
            backgroundColor: "#f9fafb",
            border: "1px solid #e5e7eb",
            borderRadius: "8px",
            padding: "10px 12px",
          }}
        >
          <div
            style={{
              fontSize: "10px",
              fontWeight: 600,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              color: "#6b7280",
            }}
          >
            {card.label}
          </div>
          <div
            style={{
              fontSize: "15px",
              fontWeight: 700,
              color: card.accent,
              marginTop: "4px",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {card.value}
          </div>
          <div style={{ fontSize: "10px", color: "#6b7280", marginTop: "2px" }}>{card.sub}</div>
        </div>
      ))}
    </div>
  );
};

export const TransactionReportDocument: React.FC<TransactionReportDocumentProps> = ({
  transactions,
  summary,
  generatedAt,
  variant = "full",
  pageNumber,
  totalPages,
  isContinuation = false,
  includeCompactMeasurementProbe = false,
}) => {
  const isPage = variant === "page";

  return (
    <div
      data-report-root="true"
      style={{
        width: `${REPORT_WIDTH_PX}px`,
        minHeight: isPage ? `${REPORT_PAGE_HEIGHT_PX}px` : undefined,
        boxSizing: "border-box",
        backgroundColor: "#ffffff",
        color: "#111827",
        fontFamily: BRAND_FONT,
        padding: "24px 28px",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {includeCompactMeasurementProbe && (
        <div data-measure-compact-top="true">
          <ReportBrandHeader
            generatedAt={generatedAt}
            totalCount={summary.totalCount}
            pageNumber={2}
            totalPages={2}
            compact
          />
        </div>
      )}

      <div data-report-top="true">
        <ReportBrandHeader
          generatedAt={generatedAt}
          totalCount={summary.totalCount}
          pageNumber={pageNumber}
          totalPages={totalPages}
          compact={isContinuation}
        />
        {!isContinuation && <SummaryStrip summary={summary} />}
      </div>

      <div style={{ flex: isPage ? "1 0 auto" : undefined }}>
        <table
          style={{
            width: "100%",
            tableLayout: "fixed",
            borderCollapse: "collapse",
            fontSize: "11.5px",
            lineHeight: 1.4,
            border: "1px solid #d1d5db",
          }}
        >
          <colgroup>
            <col style={{ width: "6%" }} />
            <col style={{ width: "15%" }} />
            <col style={{ width: "14%" }} />
            <col style={{ width: "22%" }} />
            <col style={{ width: "13%" }} />
            <col style={{ width: "12%" }} />
            <col style={{ width: "9%" }} />
            <col style={{ width: "9%" }} />
          </colgroup>
          <thead data-report-thead="true">
            <tr style={{ backgroundColor: "#1f2937", color: "#ffffff" }}>
              <th style={thStyle("left")}>ID</th>
              <th style={thStyle("left")}>Provider</th>
              <th style={thStyle("left")}>Customer</th>
              <th style={thStyle("left")}>Email</th>
              <th style={thStyle("left")}>Event</th>
              <th style={thStyle("right")}>Amount (ETB)</th>
              <th style={thStyle("center")}>Status</th>
              <th style={thStyle("left")}>Date</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  style={{
                    padding: "28px 16px",
                    textAlign: "center",
                    color: "#6b7280",
                    fontSize: "12.5px",
                    backgroundColor: "#f9fafb",
                    borderTop: "1px solid #e5e7eb",
                  }}
                >
                  No transactions have been recorded yet.
                </td>
              </tr>
            ) : (
              transactions.map((tx, idx) => {
                const badge = getStatusBadgeStyle(tx.status);
                const rowBg = idx % 2 === 0 ? "#ffffff" : "#f9fafb";
                return (
                  <tr
                    key={`${tx.id}-${idx}`}
                    data-report-row="true"
                    style={{ backgroundColor: rowBg, verticalAlign: "top" }}
                  >
                    <td style={tdStyle("left", true)}>#{tx.id}</td>
                    <td style={tdStyle("left", true)}>{tx.providerName || "—"}</td>
                    <td style={tdStyle("left")}>{tx.customerName || "—"}</td>
                    <td style={tdStyle("left")}>{tx.customerEmail || "—"}</td>
                    <td style={tdStyle("left")}>{tx.eventType || "Catering Event"}</td>
                    <td style={{ ...tdStyle("right", true), whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                      {formatEtbAmount(tx.amount)}
                    </td>
                    <td style={{ ...tdStyle("center"), whiteSpace: "nowrap" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 7px",
                          borderRadius: "999px",
                          fontSize: "10px",
                          fontWeight: 600,
                          backgroundColor: badge.bg,
                          color: badge.fg,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ ...tdStyle("left"), whiteSpace: "nowrap" }}>
                      {formatReportDate(tx.date)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div
        data-report-footer="true"
        style={{
          marginTop: isPage ? "auto" : "14px",
          paddingTop: "10px",
          borderTop: "1px solid #e5e7eb",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: "10px",
          color: "#6b7280",
        }}
      >
        <span>CaterLink Ethiopia • Confidential Transaction Report</span>
        <span>
          {pageNumber && totalPages
            ? `Page ${pageNumber} of ${totalPages} • Exported ${formatGeneratedTimestamp(generatedAt)}`
            : `Exported ${formatGeneratedTimestamp(generatedAt)}`}
        </span>
      </div>
    </div>
  );
};

const thStyle = (align: "left" | "right" | "center"): React.CSSProperties => ({
  padding: "9px 8px",
  textAlign: align,
  fontSize: "10.5px",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  borderRight: "1px solid #374151",
  borderBottom: "1px solid #374151",
});

const tdStyle = (
  align: "left" | "right" | "center",
  strong = false
): React.CSSProperties => ({
  padding: "8px",
  textAlign: align,
  color: strong ? "#111827" : "#374151",
  fontWeight: strong ? 600 : 400,
  borderTop: "1px solid #e5e7eb",
  borderRight: "1px solid #e5e7eb",
  wordBreak: "break-word",
  overflowWrap: "anywhere",
});
