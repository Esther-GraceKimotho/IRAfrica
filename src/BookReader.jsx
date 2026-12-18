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

function groupPdfText(items) {
  const rows = new Map();

  for (const item of items) {
    if (!item.str?.trim()) continue;
    const y = Math.round(item.transform?.[5] ?? 0);
    const existing = rows.get(y) || [];
    existing.push(item);
    rows.set(y, existing);
  }

  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, row]) => row
      .sort((a, b) => (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0))
      .map(item => item.str)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim())
    .filter(Boolean)
    .join("\n\n");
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
  const [epubChapters, setEpubChapters] = useState([]);
  const [activeChapter, setActiveChapter] = useState("");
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

    async function loadBook() {
      setLoading(true);
      setError("");
      setPdfPages([]);
      setPdfPage(0);
      setDocHtml("");
      setEpubToc([]);
      setEpubChapters([]);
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
          const text = groupPdfText(textContent.items || []);
          pages.push({ number: pageNumber, text });
        }

        if (cancelled) return;
        if (pages.every(page => !page.text.trim())) {
          throw new Error("This PDF appears to contain scanned page images rather than selectable text. It needs OCR processing before it can be displayed as a reflowable ebook.");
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
        const objectUrl = URL.createObjectURL(blob);
        publication = ePub(objectUrl);
        epubBookRef.current = publication;
        await publication.ready;
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }

        const navigation = publication.navigation?.toc || [];
        setEpubToc(navigation);
        setEpubChapters(navigation);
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
        return () => URL.revokeObjectURL(objectUrl);
      }
    }

    let revokeEpubUrl = null;
    Promise.resolve()
      .then(loadBook)
      .then(cleanup => { revokeEpubUrl = cleanup; })
      .catch(loadError => {
        if (!cancelled) {
          setError(loadError?.message || "Something went wrong while preparing this book.");
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (typeof revokeEpubUrl === "function") revokeEpubUrl();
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
      p: { "line-height": "1.85" },
      a: { color: "#98723b" }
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
              <article className="ink-reader-paper" style={{ fontSize: `${fontSize}%` }}>
                <div className="ink-reader-page-number">— {currentPdfPage.number} —</div>
                {currentPdfPage.text.split(/\n{2,}/).map((paragraph, index) => (
                  <p key={`${currentPdfPage.number}-${index}`}>{paragraph}</p>
                ))}
              </article>
            )}

            {isEpub && <div className="ink-reader-epub" ref={epubHostRef} />}

            {isDocx && (
              <article
                ref={docxRef}
                className="ink-reader-paper ink-reader-docx"
                style={{ fontSize: `${fontSize}%` }}
                onScroll={onDocScroll}
                dangerouslySetInnerHTML={{ __html: docHtml }}
              />
            )}
          </section>
        </div>
      )}

      <footer className="ink-reader-footer">
        <span>{progress}% read</span>
        <button onClick={onClose}>Finish reading</button>
      </footer>
    </main>
  );
}
