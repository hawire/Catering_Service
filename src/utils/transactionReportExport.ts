import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { toBlob, toPng } from "html-to-image";
import { jsPDF } from "jspdf";
import {
  computeTransactionSummary,
  REPORT_PAGE_HEIGHT_PX,
  REPORT_WIDTH_PX,
  TransactionReportDocument,
  type ExportTransaction,
} from "../app/components/TransactionReportDocument";

const A4_LANDSCAPE_WIDTH_MM = 297;
const A4_LANDSCAPE_HEIGHT_MM = 210;
const PDF_MARGIN_MM = 10;
const PDF_CONTENT_WIDTH_MM = A4_LANDSCAPE_WIDTH_MM - PDF_MARGIN_MM * 2;
const PDF_CONTENT_HEIGHT_MM = A4_LANDSCAPE_HEIGHT_MM - PDF_MARGIN_MM * 2;
const VERTICAL_PADDING_AND_GAP_PX = 68; // 48px container padding + 14px footer margin + safety buffer

export interface PageHeightConfig {
  firstPageBodyCapacity: number;
  continuationPageBodyCapacity: number;
}

/**
 * Partition row heights greedily into page slices without ever splitting a row.
 * Guarantees forward progress (>= 1 row per page) even if a single row exceeds capacity.
 */
export const paginateRowsByHeight = <T,>(
  rows: T[],
  rowHeights: number[],
  { firstPageBodyCapacity, continuationPageBodyCapacity }: PageHeightConfig
): T[][] => {
  if (rows.length === 0) {
    return [[]];
  }

  const pages: T[][] = [];
  let currentSlice: T[] = [];
  let usedHeight = 0;
  let currentCapacity = Math.max(80, firstPageBodyCapacity);

  for (let i = 0; i < rows.length; i++) {
    const rowHeight = Math.max(20, rowHeights[i] || 36);
    if (currentSlice.length > 0 && usedHeight + rowHeight > currentCapacity) {
      pages.push(currentSlice);
      currentSlice = [rows[i]];
      usedHeight = rowHeight;
      currentCapacity = Math.max(80, continuationPageBodyCapacity);
    } else {
      currentSlice.push(rows[i]);
      usedHeight += rowHeight;
    }
  }

  if (currentSlice.length > 0) {
    pages.push(currentSlice);
  }

  return pages;
};

const waitForNextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });

const createOffscreenHost = (): { host: HTMLDivElement; root: Root } => {
  const host = document.createElement("div");
  host.setAttribute("data-export-host", "true");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.width = `${REPORT_WIDTH_PX}px`;
  host.style.pointerEvents = "none";
  host.style.backgroundColor = "#ffffff";
  host.style.zIndex = "-1";
  document.body.appendChild(host);
  const root = createRoot(host);
  return { host, root };
};

const renderAndWait = async (root: Root, element: React.ReactElement): Promise<void> => {
  flushSync(() => {
    root.render(element);
  });
  await waitForNextFrame();
};

export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};

export const createTransactionsPngBlob = async (
  transactions: ExportTransaction[],
  generatedAt: Date = new Date()
): Promise<Blob> => {
  const summary = computeTransactionSummary(transactions);
  const { host, root } = createOffscreenHost();

  try {
    await renderAndWait(
      root,
      React.createElement(TransactionReportDocument, {
        transactions,
        summary,
        generatedAt,
        variant: "full",
      })
    );

    const target = host.querySelector<HTMLElement>('[data-report-root="true"]');
    if (!target) {
      throw new Error("Unable to mount transaction report layout for PNG export.");
    }

    const blob = await toBlob(target, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      width: REPORT_WIDTH_PX,
      height: target.scrollHeight,
      skipFonts: true,
      style: { margin: "0" },
    });

    if (!blob) {
      throw new Error("Failed to encode transaction report image.");
    }

    return blob;
  } finally {
    root.unmount();
    host.remove();
  }
};

export const createTransactionsPdfBlob = async (
  transactions: ExportTransaction[],
  generatedAt: Date = new Date()
): Promise<Blob> => {
  const summary = computeTransactionSummary(transactions);
  const { host, root } = createOffscreenHost();

  try {
    // Pass 1: Measure real wrapped row heights and header/footer heights in the shared layout
    await renderAndWait(
      root,
      React.createElement(TransactionReportDocument, {
        transactions,
        summary,
        generatedAt,
        variant: "full",
        includeCompactMeasurementProbe: true,
      })
    );

    const fullTopEl = host.querySelector<HTMLElement>('[data-report-top="true"]');
    const compactTopEl = host.querySelector<HTMLElement>('[data-measure-compact-top="true"]');
    const theadEl = host.querySelector<HTMLElement>('[data-report-thead="true"]');
    const footerEl = host.querySelector<HTMLElement>('[data-report-footer="true"]');
    const rowEls = Array.from(host.querySelectorAll<HTMLElement>('[data-report-row="true"]'));

    const fullTopH = fullTopEl ? fullTopEl.getBoundingClientRect().height : 200;
    const compactTopH = compactTopEl ? compactTopEl.getBoundingClientRect().height : 85;
    const theadH = theadEl ? theadEl.getBoundingClientRect().height : 36;
    const footerH = footerEl ? footerEl.getBoundingClientRect().height : 28;
    const rowHeights = rowEls.map((el) => el.getBoundingClientRect().height);

    const firstPageBodyCapacity =
      REPORT_PAGE_HEIGHT_PX - fullTopH - theadH - footerH - VERTICAL_PADDING_AND_GAP_PX;
    const continuationPageBodyCapacity =
      REPORT_PAGE_HEIGHT_PX - compactTopH - theadH - footerH - VERTICAL_PADDING_AND_GAP_PX;

    const pages = paginateRowsByHeight(transactions, rowHeights, {
      firstPageBodyCapacity,
      continuationPageBodyCapacity,
    });

    const pdf = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a4",
      compress: true,
    });

    for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
      await renderAndWait(
        root,
        React.createElement(TransactionReportDocument, {
          transactions: pages[pageIdx],
          summary,
          generatedAt,
          variant: "page",
          pageNumber: pageIdx + 1,
          totalPages: pages.length,
          isContinuation: pageIdx > 0,
        })
      );

      const pageEl = host.querySelector<HTMLElement>('[data-report-root="true"]');
      if (!pageEl) {
        throw new Error(`Unable to render transaction report page ${pageIdx + 1}.`);
      }

      const pageHeightPx = pageEl.scrollHeight;
      const dataUrl = await toPng(pageEl, {
        pixelRatio: 2,
        backgroundColor: "#ffffff",
        width: REPORT_WIDTH_PX,
        height: pageHeightPx,
        skipFonts: true,
        style: { margin: "0" },
      });

      if (pageIdx > 0) {
        pdf.addPage("a4", "landscape");
      }

      const rawImgHeightMm = (pageHeightPx / REPORT_WIDTH_PX) * PDF_CONTENT_WIDTH_MM;
      const scale = Math.min(1, PDF_CONTENT_HEIGHT_MM / rawImgHeightMm);
      const drawWidthMm = PDF_CONTENT_WIDTH_MM * scale;
      const drawHeightMm = rawImgHeightMm * scale;
      const xMm = PDF_MARGIN_MM + (PDF_CONTENT_WIDTH_MM - drawWidthMm) / 2;

      pdf.addImage(dataUrl, "PNG", xMm, PDF_MARGIN_MM, drawWidthMm, drawHeightMm, undefined, "FAST");
    }

    return pdf.output("blob");
  } finally {
    root.unmount();
    host.remove();
  }
};

export const exportTransactionsAsPng = async (
  transactions: ExportTransaction[],
  filename = "transaction-history.png"
): Promise<Blob> => {
  const blob = await createTransactionsPngBlob(transactions);
  downloadBlob(blob, filename);
  return blob;
};

export const exportTransactionsAsPdf = async (
  transactions: ExportTransaction[],
  filename = "transaction-history.pdf"
): Promise<Blob> => {
  const blob = await createTransactionsPdfBlob(transactions);
  downloadBlob(blob, filename);
  return blob;
};
