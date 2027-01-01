import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Crosshair, FileText, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CompileResponse } from '../../shared/types.ts';
import { useIdeStore } from '../../store/useIdeStore.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface RenderedPageMeta {
  pageNumber: number;
  widthPts: number;
  heightPts: number;
}

interface PdfViewerProps {
  overrideCompileResult?: CompileResponse | null;
  overrideIsCompiling?: boolean;
  readOnly?: boolean;
  onPublicInverseSyncTex?: (page: number, x: number, y: number) => void;
}

export function PdfViewer({
  overrideCompileResult,
  overrideIsCompiling,
  readOnly = false,
  onPublicInverseSyncTex,
}: PdfViewerProps = {}) {
  const storeCompileResult = useIdeStore((s) => s.compileResult);
  const storeIsCompiling = useIdeStore((s) => s.isCompiling);
  const activeTabPath = useIdeStore((s) => s.activeTabPath);
  const syncTexHighlight = useIdeStore((s) => s.syncTexHighlight);
  const forwardSyncTex = useIdeStore((s) => s.forwardSyncTex);
  const inverseSyncTex = useIdeStore((s) => s.inverseSyncTex);

  const compileResult = overrideCompileResult !== undefined ? overrideCompileResult : storeCompileResult;
  const isCompiling = overrideIsCompiling !== undefined ? overrideIsCompiling : storeIsCompiling;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const textLayerRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const pageWrapperRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const scrollRatioRef = useRef<number>(0);

  const [scale, setScale] = useState<number>(1.05);
  const [pages, setPages] = useState<RenderedPageMeta[]>([]);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [activeHighlight, setActiveHighlight] = useState<typeof syncTexHighlight>(null);

  const pdfBase64 = compileResult?.pdfBase64;

  // Render PDF pages + selectable text layer whenever pdfBase64 or scale changes
  useEffect(() => {
    if (!pdfBase64) {
      setPages([]);
      return;
    }

    let cancelled = false;
    const container = containerRef.current;
    if (container && container.scrollHeight > container.clientHeight) {
      scrollRatioRef.current = container.scrollTop / (container.scrollHeight - container.clientHeight);
    }

    const activeTextLayers: pdfjsLib.TextLayer[] = [];

    async function renderAll() {
      const binary = atob(pdfBase64!);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

      const doc = await pdfjsLib.getDocument({ data: bytes }).promise;
      if (cancelled) return;

      const metaList: RenderedPageMeta[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        metaList.push({ pageNumber: p, widthPts: vp.width, heightPts: vp.height });
      }
      if (cancelled) return;
      setPages(metaList);

      // Wait one animation frame for canvas & text layer refs to mount
      await new Promise((r) => requestAnimationFrame(r));
      if (cancelled) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const canvas = canvasRefs.current.get(p);
        if (!canvas || cancelled) continue;

        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        }
        if (cancelled) return;

        // Render selectable & copyable PDF text layer directly over canvas
        const textDiv = textLayerRefs.current.get(p);
        if (textDiv) {
          textDiv.innerHTML = '';
          textDiv.style.width = `${Math.floor(viewport.width)}px`;
          textDiv.style.height = `${Math.floor(viewport.height)}px`;
          textDiv.style.setProperty('--total-scale-factor', String(scale));

          const textLayer = new pdfjsLib.TextLayer({
            textContentSource: page.streamTextContent(),
            container: textDiv,
            viewport,
          });
          activeTextLayers.push(textLayer);
          await textLayer.render().catch(() => undefined);
        }
      }

      // Restore scroll ratio across builds
      if (container && scrollRatioRef.current > 0) {
        const maxScroll = container.scrollHeight - container.clientHeight;
        if (maxScroll > 0) {
          container.scrollTop = scrollRatioRef.current * maxScroll;
        }
      }
    }

    void renderAll();
    return () => {
      cancelled = true;
      for (const tl of activeTextLayers) {
        tl.cancel();
      }
    };
  }, [pdfBase64, scale]);

  // Handle forward SyncTeX highlight & scroll
  useEffect(() => {
    if (!syncTexHighlight) return;
    setActiveHighlight(syncTexHighlight);
    const el = pageWrapperRefs.current.get(syncTexHighlight.page);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = setTimeout(() => setActiveHighlight(null), 2200);
    return () => clearTimeout(timer);
  }, [syncTexHighlight]);

  const handleScroll = () => {
    const container = containerRef.current;
    if (!container) return;
    if (container.scrollHeight > container.clientHeight) {
      scrollRatioRef.current = container.scrollTop / (container.scrollHeight - container.clientHeight);
    }
    const mid = container.scrollTop + container.clientHeight * 0.35;
    for (const pm of pages) {
      const el = pageWrapperRefs.current.get(pm.pageNumber);
      if (el && el.offsetTop <= mid && el.offsetTop + el.offsetHeight >= mid) {
        setCurrentPage(pm.pageNumber);
        break;
      }
    }
  };

  const handlePageClick = (e: React.MouseEvent<HTMLDivElement>, pageNum: number) => {
    // Allow Ctrl/Cmd+Click or Alt+Click for Inverse SyncTeX without breaking normal PDF text selection
    if (!e.ctrlKey && !e.metaKey && !e.altKey) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPts = (e.clientX - rect.left) / scale;
    const yPts = (e.clientY - rect.top) / scale;
    if (readOnly) {
      onPublicInverseSyncTex?.(pageNum, xPts, yPts);
    } else {
      void inverseSyncTex(pageNum, xPts, yPts);
    }
  };

  return (
    <div className="relative flex h-full flex-col bg-[#09090B]">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-auto p-5"
      >
        {!pdfBase64 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-[#71717A]">
            <FileText className="h-8 w-8 text-[#3F3F46]" />
            <span>{isCompiling ? 'Compiling manuscript...' : 'Compile your project to preview the PDF.'}</span>
          </div>
        ) : (
          <div className="mx-auto flex flex-col items-center gap-5 pb-14">
            {pages.map((pm) => {
              const showBox = activeHighlight && activeHighlight.page === pm.pageNumber;
              return (
                <div
                  key={pm.pageNumber}
                  ref={(el) => {
                    if (el) pageWrapperRefs.current.set(pm.pageNumber, el);
                    else pageWrapperRefs.current.delete(pm.pageNumber);
                  }}
                  onClick={(e) => handlePageClick(e, pm.pageNumber)}
                  title="Select text to copy · Ctrl/Cmd+Click to jump to LaTeX source"
                  className="relative cursor-text select-text overflow-hidden rounded border border-[#27272A] bg-white shadow-xl"
                >
                  <canvas
                    className="block"
                    ref={(el) => {
                      if (el) canvasRefs.current.set(pm.pageNumber, el);
                      else canvasRefs.current.delete(pm.pageNumber);
                    }}
                  />
                  <div
                    className="textLayer"
                    ref={(el) => {
                      if (el) textLayerRefs.current.set(pm.pageNumber, el);
                      else textLayerRefs.current.delete(pm.pageNumber);
                    }}
                  />
                  {showBox && (
                    <div
                      className="pointer-events-none absolute z-10 rounded-sm border border-[#2563EB] bg-[#3B82F6]/20 transition-opacity"
                      style={{
                        left: `${activeHighlight.x * scale - 4}px`,
                        top: `${activeHighlight.y * scale - 2}px`,
                        width: `${activeHighlight.width * scale + 8}px`,
                        height: `${activeHighlight.height * scale + 4}px`,
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating zoom, page & SyncTeX control bar */}
      {pdfBase64 && (
        <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-md border border-[#27272A] bg-[#111113]/90 px-2 py-1 text-xs text-[#FAFAFA] backdrop-blur-md shadow-lg">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[44px] text-center font-mono text-[11px] tabular-nums text-[#FAFAFA]">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <span className="mx-1 h-3.5 w-px bg-[#27272A]" />

          <span className="px-1.5 font-mono text-[11px] tabular-nums text-[#A1A1AA] whitespace-nowrap">
            {currentPage} / {pages.length || 1}
          </span>

          {!readOnly && (
            <>
              <span className="mx-1 h-3.5 w-px bg-[#27272A]" />

              <button
                type="button"
                onClick={() => {
                  if (activeTabPath) void forwardSyncTex(activeTabPath, 1);
                }}
                className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA] whitespace-nowrap"
                title="Forward SyncTeX (Ctrl/Cmd+Alt+J in editor)"
              >
                <Crosshair className="h-3 w-3" />
                <span>SyncTeX</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
