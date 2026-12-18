import React, { useEffect, useMemo, useRef, useState } from "react";
import ePub from "epubjs";
import mammoth from "mammoth/mammoth.browser";
import DOMPurify from "dompurify";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function getFormat(book) {
  const name = (book?.manuscript_name || "").toLowerCase();
  const type = (book?.manuscript_type || "").toLowerCase();

  if (name.endsWith(".pdf") || type.includes("pdf")) return "pdf";
  if (name.endsWith(".epub") || type.includes("epub")) return "epub";
  if (name.endsWith(".docx") || type.includes("wordprocessingml")) return "docx";
  return "unknown";
}

/**
 * Reconstructs ordinary, single-column book text from PDF.js positioned text
 * fragments. Unlike the previous version, it does not make every visual line
 * a separate paragraph.
 */
function reconstructPdfParagraphs(items, pageWidth) {
  const usable = (items || []).filter(item => item.str?.trim() && item.transform);
  if (!usable.length) return [];

  const heights = usable
    .map(item => Math.abs(item.height || item.transform?.[3] || 0))
    .filter(value => value > 0);
  const sortedHeights = [...heights].sort((a, b) => a - b);
  const medianHeight = sortedHeights.length
    ? sortedHeights[Math.floor(sortedHeights.length / 2)]
    : 10;
  const baselineTolerance = Math.max(1.5, Math.min(3.5, medianHeight * 0.28));

  // Cluster text fragments that share approximately the same baseline.
  const lines = [];
  const ordered = [...usable].sort((a, b) => {
    const yDifference = (b.transform[5] || 0) - (a.transform[5] || 0);
    return Math.abs(yDifference) > baselineTolerance
      ? yDifference
      : (a.transform[4] || 0) - (b.transform[4] || 0);
  });

  for (const item of ordered) {
    const x = item.transform[4] || 0;
    const y = item.transform[5] || 0;
    let line = lines.find(candidate => Math.abs(candidate.y - y) <= baselineTolerance);

    if (!line) {
      line = { y, items: [] };
      lines.push(line);
    }
    line.items.push({ ...item, x, y });
    // Average the baseline slightly to accommodate mixed fonts on one line.
    line.y = line.items.reduce((sum, part) => sum + part.y, 0) / line.items.length;
  }

  const visualLines = lines
    .map(line => {
      const fragments = line.items.sort((a, b) => a.x - b.x);
      let text = "";
      let previous = null;

      for (const fragment of fragments) {
        const part = fragment.str.replace(/\s+/g, " ").trim();
        if (!part) continue;

        if (previous) {
          const previousEnd = previous.x + Math.max(0, previous.width || 0);
          const gap = fragment.x - previousEnd;
          const fontSize = Math.max(
            1,
            Math.abs(fragment.height || fragment.transform?.[3] || medianHeight)
          );
          const needsSpace = gap > Math.max(1.2, fontSize * 0.16)
            && !/[([{"'—-]$/.test(text)
            && !/^[,.;:!?%)\]}]/.test(part);

          if (needsSpace && !/\s$/.test(text)) text += " ";
        }

        text += part;
        previous = fragment;
      }

      const first = fragments[0];
      const last = fragments[fragments.length - 1];
      const right = last ? last.x + Math.max(0, last.width || 0) : 0;

      return {
        y: line.y,
        x: first?.x || 0,
        right,
        text: text.replace(/\s+/g, " ").trim(),
        height: medianHeight
      };
    })
    .filter(line => line.text)
    .sort((a, b) => b.y - a.y);

  if (!visualLines.length) return [];

  const leftMargin = Math.min(...visualLines.map(line => line.x));
  const typicalLineGap = medianHeight * 1.45;
  const paragraphGapThreshold = Math.max(medianHeight * 0.72, typicalLineGap * 0.48);
  const paragraphs = [];
  let current = "";

  for (let index = 0; index < visualLines.length; index += 1) {
    const line = visualLines[index];
    const previous = visualLines[index - 1];

    if (!previous) {
      current = line.text;
      continue;
    }

    const verticalGap = previous.y - line.y;
    const indentation = line.x - leftMargin;
    const isIndentedNewParagraph = indentation > medianHeight * 1.15;
    const isLargeVerticalGap = verticalGap > paragraphGapThreshold;
    const isNewParagraph = isLargeVerticalGap || isIndentedNewParagraph;

    if (isNewParagraph && current.trim()) {
      paragraphs.push(current.trim());
      current = line.text;
    } else {
      // A hyphen at a line ending usually means a word was split for layout.
      if (/-$/.test(current) && /^[a-z]/.test(line.text)) {
        current = current.slice(0, -1) + line.text;
      } else {
        current += ` ${line.text}`;
      }
    }
  }

  if (current.trim()) paragraphs.push(current.trim());

  // Avoid returning an empty result if a PDF uses unusual positioning.
  return paragraphs.filter(Boolean);
}


function isLikelyPdfHeading(text) {
  const value = text.trim();

  if (!value || value.length > 90) return false;

  // Recognise common chapter and section labels.
  if (/^(chapter|part|prologue|epilogue|introduction|conclusion)\b/i.test(value)) {
    return true;
  }

  // Recognise short, fully capitalised headings.
  if (
    value.length >= 3 &&
    value.length <= 65 &&
    value === value.toUpperCase() &&
    /[A-Z]/.test(value)
  ) {
    return true;
  }

  return false;
}

export default function BookReader({ book, supabase, onClose }) {
  const format = getFormat(book);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fontSize, setFontSize] = useState(100);
  const [theme, setTheme] = useState("sepia");
  const [pdfPages, setPdfPages] = useState([]);
  const [pdfPage, setPdfPage] = useState(0);
  const [docHtml, setDocHtml] = useState("");
  const [epubLocation, setEpubLocation] = useState("");
  const [epubToc, setEpubToc] = useState([]);
  const [progress, setProgress] = useState(0);
  const epubHostRef = useRef(null);
  const renditionRef = useRef(null);
  const epubBookRef = useRef(null);
  const docRef = useRef(null);
  const docxRef = useRef(null);

  const themeClass = `reader-theme-${theme}`;
  const isPdf = format === "pdf";
  const isEpub = format === "epub";
  const isDocx = format === "docx";

  useEffect(() => {
    let cancelled = false;
    let publication = null;
    let rendition = null;
    let epubObjectUrl = null;

    async function loadBook() {
      setLoading(true);
      setError("");
      setPdfPages([]);
      setPdfPage(0);
      setDocHtml("");
      setEpubToc([]);
      setProgress(0);

      if (!supabase || !book?.manuscript_path) {
        setError("The complete manuscript for this title is not available yet.");
        setLoading(false);
        return;
      }

      if (format === "unknown") {
        setError("This file format is not supported yet.");
        setLoading(false);
        return;
      }

      const { data, error: downloadError } = await supabase.storage
        .from("book-manuscripts")
        .download(book.manuscript_path);

      if (cancelled) return;
      if (downloadError || !data) {
        throw new Error(downloadError?.message || "We couldn't download this manuscript.");
      }

      const buffer = await data.arrayBuffer();
      if (cancelled) return;

      if (isPdf) {
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
        docRef.current = pdf;
        const pages = [];

        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
          if (cancelled) return;
          const page = await pdf.getPage(pageNumber);
          const textContent = await page.getTextContent();
          const viewport = page.getViewport({ scale: 1 });
          const paragraphs = reconstructPdfParagraphs(
            textContent.items || [],
            viewport.width
          );
          pages.push({ number: pageNumber, paragraphs });
        }

        if (cancelled) return;
        if (pages.every(page => page.paragraphs.length === 0)) {
          throw new Error(
            "This PDF appears to contain scanned page images rather than selectable text. It needs OCR processing before it can be displayed as a reflowable ebook."
          );
        }
        setPdfPages(pages);
        setLoading(false);
        return;
      }

      if (isDocx) {
        const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
        if (cancelled) return;
        const cleanHtml = DOMPurify.sanitize(result.value, {
          USE_PROFILES: { html: true }
        });
        setDocHtml(cleanHtml);
        setLoading(false);
        return;
      }

      if (isEpub) {
        const blob = new Blob([buffer], { type: "application/epub+zip" });
        epubObjectUrl = URL.createObjectURL(blob);
        publication = ePub(epubObjectUrl);
        epubBookRef.current = publication;
        await publication.ready;
        if (cancelled) return;

        const navigation = publication.navigation?.toc || [];
        setEpubToc(navigation);
        rendition = publication.renderTo(epubHostRef.current, {
          width: "100%",
          height: "100%",
          spread: "none",
          flow: "paginated"
        });
        renditionRef.current = rendition;
        rendition.on("relocated", location => {
          if (cancelled) return;
          const displayed = location?.start?.displayed;
          const percentage = location?.start?.percentage;
          if (typeof percentage === "number") setProgress(Math.round(percentage * 100));
          if (displayed) setEpubLocation(`Page ${displayed.page} of ${displayed.total}`);
        });
        await rendition.display();
        if (!cancelled) setLoading(false);
      }
    }

    loadBook().catch(loadError => {
      if (!cancelled) {
        setError(loadError?.message || "Something went wrong while preparing this book.");
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      if (epubObjectUrl) URL.revokeObjectURL(epubObjectUrl);
      try { rendition?.destroy(); } catch {}
      try { publication?.destroy(); } catch {}
      renditionRef.current = null;
      epubBookRef.current = null;
      docRef.current?.destroy?.();
      docRef.current = null;
    };
  }, [book?.id, book?.manuscript_path, format, supabase, isPdf, isEpub, isDocx]);

  
useEffect(() => {
  if (!isEpub || !renditionRef.current) return;

  renditionRef.current.themes.fontSize(`${fontSize}%`);

  renditionRef.current.themes.default({
    body: {
      color: theme === "dark" ? "#eee8dc" : "#302b23",
      background: theme === "dark" ? "#202722" : theme === "sepia" ? "#f4ecd9" : "#fffdf8",
      "font-family": "Georgia, 'Times New Roman', serif",
      "line-height": "1.85"
    },
    p: {
      "line-height": "1.85",
      "font-size": "1em"
    },
    h1: {
      "font-family": "Georgia, 'Times New Roman', serif",
      "font-size": "2em",
      "font-weight": "bold",
      "line-height": "1.3",
      "text-align": "center",
      "margin-top": "1.8em",
      "margin-bottom": "1.2em",
      color: theme === "dark" ? "#e5c58b" : "#55432e"
    },
    h2: {
      "font-family": "Georgia, 'Times New Roman', serif",
      "font-size": "1.55em",
      "font-weight": "bold",
      "line-height": "1.4",
      "margin-top": "1.5em",
      "margin-bottom": "0.8em",
      color: theme === "dark" ? "#e5c58b" : "#55432e"
    },
    h3: {
      "font-size": "1.25em",
      "font-weight": "bold",
      "margin-top": "1.2em",
      "margin-bottom": "0.6em"
    },
    a: {
      color: "#98723b"
    }
  });
}, [fontSize, theme, isEpub, loading]);


  const docHeadings = useMemo(() => {
    if (!docHtml) return [];
    const matches = [...docHtml.matchAll(/<(h1|h2|h3)[^>]*>(.*?)<\/\1>/gi)];
    return matches.map((match, index) => ({
      id: `doc-heading-${index}`,
      label: match[2].replace(/<[^>]*>/g, "").trim()
    })).filter(item => item.label);
  }, [docHtml]);

  function changeFont(amount) {
    setFontSize(current => Math.min(160, Math.max(80, current + amount)));
  }

  function goPrevious() {
    if (isPdf) setPdfPage(current => Math.max(0, current - 1));
    if (isEpub) renditionRef.current?.prev();
  }

  function goNext() {
    if (isPdf) setPdfPage(current => Math.min(pdfPages.length - 1, current + 1));
    if (isEpub) renditionRef.current?.next();
  }

  function goToChapter(href) {
    if (isEpub) renditionRef.current?.display(href);
    if (isDocx) {
      const headings = docxRef.current?.querySelectorAll("h1,h2,h3") || [];
      const target = [...headings].find(node => node.textContent.trim() === href);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function onDocScroll(event) {
    const element = event.currentTarget;
    const range = element.scrollHeight - element.clientHeight;
    setProgress(range > 0 ? Math.round((element.scrollTop / range) * 100) : 100);
  }

  const totalPages = isPdf ? pdfPages.length : 0;
  const currentPdfPage = pdfPages[pdfPage];

  useEffect(() => {
    if (isPdf && totalPages > 0) {
      setProgress(Math.round(((pdfPage + 1) / totalPages) * 100));
    }
  }, [isPdf, pdfPage, totalPages]);

  const paperStyle = {
    fontSize: `${fontSize}%`,
    fontFamily: "Georgia, 'Times New Roman', serif",
    lineHeight: 1.85,
    letterSpacing: "0.01em",
    fontWeight: 400,
    textAlign: "left",
    whiteSpace: "normal",
    overflowWrap: "break-word"
  };

  return (
    <main className={`ink-reader ${themeClass}`}>
      <header className="ink-reader-header">
        <button className="ink-reader-back" onClick={onClose}>← Library</button>
        <div className="ink-reader-title">
          <span>INKROUTE AFRICA · READING ROOM</span>
          <h1>{book?.title || "Untitled book"}</h1>
          <p>by {book?.author_name || book?.author || "Unknown author"}</p>
        </div>
        <div className="ink-reader-brand">IR</div>
      </header>

      <nav className="ink-reader-controls" aria-label="Reader settings">
        <div className="ink-reader-control-group">
          <button onClick={() => changeFont(-10)} aria-label="Decrease font size">A−</button>
          <span>{fontSize}%</span>
          <button onClick={() => changeFont(10)} aria-label="Increase font size">A+</button>
        </div>
        <div className="ink-reader-control-group">
          <button className={theme === "light" ? "selected" : ""} onClick={() => setTheme("light")}>Light</button>
          <button className={theme === "sepia" ? "selected" : ""} onClick={() => setTheme("sepia")}>Sepia</button>
          <button className={theme === "dark" ? "selected" : ""} onClick={() => setTheme("dark")}>Dark</button>
        </div>
        {(isPdf || isEpub) && (
          <div className="ink-reader-control-group">
            <button onClick={goPrevious} disabled={isPdf && pdfPage === 0}>Previous</button>
            <span>{isPdf ? `${Math.min(pdfPage + 1, totalPages)} / ${totalPages || "—"}` : epubLocation || "Reading"}</span>
            <button onClick={goNext} disabled={isPdf && pdfPage >= totalPages - 1}>Next</button>
          </div>
        )}
      </nav>

      <div className="ink-reader-progress" aria-label={`Reading progress ${progress}%`}>
        <span style={{ width: `${progress}%` }} />
      </div>

      {loading && <div className="ink-reader-message">Preparing your reading room…</div>}
      {error && (
        <div className="ink-reader-message ink-reader-error">
          <h2>We couldn't open this book.</h2>
          <p>{error}</p>
          <button onClick={onClose}>Return to library</button>
        </div>
      )}

      {!loading && !error && (
        <div className="ink-reader-layout">
          {((isEpub && epubToc.length > 0) || (isDocx && docHeadings.length > 0)) && (
            <aside className="ink-reader-toc">
              <h2>Contents</h2>
              {isEpub && epubToc.map((item, index) => (
                <button key={`${item.href}-${index}`} onClick={() => goToChapter(item.href)}>
                  {item.label}
                </button>
              ))}
              {isDocx && docHeadings.map(item => (
                <button key={item.id} onClick={() => goToChapter(item.label)}>
                  {item.label}
                </button>
              ))}
            </aside>
          )}

          <section className="ink-reader-page-area">
            {isPdf && currentPdfPage && (
              <article className="ink-reader-paper ink-reader-pdf" style={paperStyle}>
                <div className="ink-reader-page-number">— {currentPdfPage.number} —</div>
                {currentPdfPage.paragraphs.map((paragraph, index) => {
  const heading = isLikelyPdfHeading(paragraph);

  return (
    <p
      className={`ink-reader-pdf-paragraph ${
        heading ? "ink-reader-pdf-heading" : ""
      }`}
      key={`${currentPdfPage.number}-${index}`}
    >
      {paragraph}
    </p>
  );
})}
              </article>
            )}

            {isEpub && <div className="ink-reader-epub" ref={epubHostRef} />}

            {isDocx && (
              <article
                ref={docxRef}
                className="ink-reader-paper ink-reader-docx"
                style={paperStyle}
                onScroll={onDocScroll}
                dangerouslySetInnerHTML={{ __html: docHtml }}
              />
            )}
          </section>
        </div>
      )}

            {(isPdf || isEpub) && !loading && !error && (
        <div className="ink-reader-bottom-navigation">
          <button
            onClick={goPrevious}
            disabled={isPdf && pdfPage === 0}
          >
            Previous
          </button>

          <span>
            {isPdf
              ? `${Math.min(pdfPage + 1, totalPages)} / ${totalPages || "—"}`
              : epubLocation || "Reading"}
          </span>

          <button
            onClick={goNext}
            disabled={isPdf && pdfPage >= totalPages - 1}
          >
            Next
          </button>
        </div>
      )}

      <footer className="ink-reader-footer">
        <span>{progress}% read</span>
        <button onClick={onClose}>Finish reading</button>
      </footer>
    </main>
  );
}
