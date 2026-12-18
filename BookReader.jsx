import React, { useEffect, useRef, useState } from "react";
import ePub from "epubjs";
import mammoth from "mammoth/mammoth.browser";
import DOMPurify from "dompurify";

function getFormat(book) {
  const name = (book.manuscript_name || "").toLowerCase();
  const type = (book.manuscript_type || "").toLowerCase();

  if (name.endsWith(".pdf") || type.includes("pdf")) return "pdf";
  if (name.endsWith(".epub") || type.includes("epub")) return "epub";
  if (name.endsWith(".docx") || type.includes("wordprocessingml")) return "docx";
  return "unknown";
}

export default function BookReader({ book, supabase, onClose }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [docHtml, setDocHtml] = useState("");
  const [fontSize, setFontSize] = useState(100);
  const [readerTheme, setReaderTheme] = useState("light");
  const [pageLabel, setPageLabel] = useState("");
  const epubHostRef = useRef(null);
  const renditionRef = useRef(null);
  const epubBookRef = useRef(null);
  const objectUrlRef = useRef("");

  const format = getFormat(book);
  const isDark = readerTheme === "dark";

  useEffect(() => {
    let cancelled = false;
    let localUrl = "";

    async function loadManuscript() {
      setLoading(true);
      setError("");
      setDocHtml("");
      setFileUrl("");

      if (!supabase || !book?.manuscript_path) {
        setError("This title does not have an uploaded manuscript yet.");
        setLoading(false);
        return;
      }

      if (format === "unknown") {
        setError("This manuscript format is not supported. Please contact the author.");
        setLoading(false);
        return;
      }

      const { data, error: downloadError } = await supabase.storage
        .from("book-manuscripts")
        .download(book.manuscript_path);

      if (cancelled) return;

      if (downloadError || !data) {
        setError(downloadError?.message || "The manuscript could not be loaded.");
        setLoading(false);
        return;
      }

      localUrl = URL.createObjectURL(data);
      objectUrlRef.current = localUrl;

      if (format === "docx") {
        try {
          const arrayBuffer = await data.arrayBuffer();
          const result = await mammoth.convertToHtml({ arrayBuffer });
          if (cancelled) return;
          setDocHtml(DOMPurify.sanitize(result.value, {
            USE_PROFILES: { html: true }
          }));
          setLoading(false);
        } catch (conversionError) {
          if (!cancelled) {
            setError(`The Word document could not be displayed: ${conversionError.message}`);
            setLoading(false);
          }
        }
        return;
      }

      setFileUrl(localUrl);
      if (format === "pdf") setLoading(false);
    }

    loadManuscript().catch(loadError => {
      if (!cancelled) {
        setError(loadError.message || "Something went wrong while opening this book.");
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      if (renditionRef.current) {
        try { renditionRef.current.destroy(); } catch { /* already closed */ }
        renditionRef.current = null;
      }
      if (epubBookRef.current) {
        try { epubBookRef.current.destroy(); } catch { /* already closed */ }
        epubBookRef.current = null;
      }
      if (localUrl) URL.revokeObjectURL(localUrl);
      if (objectUrlRef.current === localUrl) objectUrlRef.current = "";
    };
  }, [book?.id, book?.manuscript_path, format, supabase]);

  useEffect(() => {
    if (format !== "epub" || !fileUrl || !epubHostRef.current) return;

    let cancelled = false;
    const publication = ePub(fileUrl);
    epubBookRef.current = publication;

    const rendition = publication.renderTo(epubHostRef.current, {
      width: "100%",
      height: "100%",
      spread: "none",
      flow: "paginated"
    });
    renditionRef.current = rendition;

    rendition.on("relocated", location => {
      const current = location?.start?.displayed;
      if (current) setPageLabel(`Page ${current.page} of ${current.total}`);
    });

    rendition.display().then(() => {
      if (!cancelled) setLoading(false);
    }).catch(renderError => {
      if (!cancelled) {
        setError(`The EPUB could not be displayed: ${renderError.message}`);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      try { rendition.destroy(); } catch { /* already closed */ }
      try { publication.destroy(); } catch { /* already closed */ }
      renditionRef.current = null;
      epubBookRef.current = null;
    };
  }, [fileUrl, format]);

  useEffect(() => {
    if (format === "epub" && renditionRef.current) {
      renditionRef.current.themes.fontSize(`${fontSize}%`);
      renditionRef.current.themes.default({
        body: {
          color: isDark ? "#eee8dc" : "#292820",
          background: isDark ? "#202722" : "#fffdf8",
          "font-family": "Georgia, serif",
          "line-height": "1.85"
        },
        p: { "line-height": "1.85" },
        a: { color: isDark ? "#d8b878" : "#8b682f" }
      });
    }
  }, [fontSize, isDark, format]);

  function changeFont(amount) {
    setFontSize(current => Math.min(160, Math.max(80, current + amount)));
  }

  function previousPage() {
    if (format === "epub") renditionRef.current?.prev();
  }

  function nextPage() {
    if (format === "epub") renditionRef.current?.next();
  }

  return (
    <main className={`reading-room ${isDark ? "reading-room-dark" : ""}`}>
      <header className="reading-room-header">
        <button className="reader-back-btn" onClick={onClose}>← Back to library</button>
        <div className="reader-book-heading">
          <span className="reader-kicker">INKROUTE AFRICA · READING ROOM</span>
          <h1>{book.title}</h1>
          <p>by {book.author_name || book.author || "Unknown author"}</p>
        </div>
        <div className="reader-header-mark">IR</div>
      </header>

      <section className="reader-toolbar" aria-label="Reading controls">
        <span className="reader-format">{format.toUpperCase()} EDITION</span>
        <div className="reader-toolbar-actions">
          {format !== "pdf" && (
            <>
              <button type="button" onClick={() => changeFont(-10)} aria-label="Decrease text size">A−</button>
              <span className="reader-size-label">{fontSize}%</span>
              <button type="button" onClick={() => changeFont(10)} aria-label="Increase text size">A+</button>
            </>
          )}
          <button type="button" onClick={() => setReaderTheme(isDark ? "light" : "dark")}>
            {isDark ? "Light page" : "Dark page"}
          </button>
          {format === "epub" && (
            <>
              <button type="button" onClick={previousPage} aria-label="Previous page">←</button>
              <button type="button" onClick={nextPage} aria-label="Next page">→</button>
            </>
          )}
        </div>
      </section>

      <section className="reader-stage">
        {loading && <div className="reader-message"><span className="reader-spinner"/> Preparing your reading room…</div>}
        {error && <div className="reader-message reader-error"><h2>We couldn't open this book.</h2><p>{error}</p><button onClick={onClose}>Return to library</button></div>}

        {!loading && !error && format === "pdf" && fileUrl && (
          <iframe
            className="reader-pdf-frame"
            src={`${fileUrl}#toolbar=1&navpanes=0&view=FitH`}
            title={`Reading ${book.title}`}
          />
        )}

        {format === "epub" && fileUrl && (
          <div className="reader-epub-wrap">
            <div ref={epubHostRef} className="reader-epub-view"/>
            {pageLabel && <div className="reader-page-label">{pageLabel}</div>}
          </div>
        )}

        {!loading && !error && format === "docx" && docHtml && (
          <article
            className="reader-docx"
            style={{ fontSize: `${fontSize}%` }}
            dangerouslySetInnerHTML={{ __html: docHtml }}
          />
        )}
      </section>

      <footer className="reader-footer">
        <span>Settle in. The next page is yours.</span>
        <button onClick={onClose}>Finish reading</button>
      </footer>
    </main>
  );
}
