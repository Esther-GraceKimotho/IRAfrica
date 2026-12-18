import React, { useEffect, useMemo, useState } from "react";
import { supabase, isSupabaseConfigured } from "./supabase";
import BookReader from "./BookReader";
import {
  BookOpen, Search, Menu, X, Feather, Users, Trophy, LogIn, Plus,
  LogOut, Library, MessageCircle, ShieldCheck, CheckCircle, XCircle,
  Clock, BookMarked, RefreshCw, FileText, Download, Trash2, KeyRound
} from "lucide-react";

const starterBooks = [
  { id: "almost-then-always", title: "Almost, Then Always", author: "Esther Grace Kimotho", genre: "Romance", description: "A story about longing, timing and the quiet ways love changes us.", status: "published", cover_url: "", source: "starter" },
  { id: "fallen", title: "Fallen", author: "Esther Grace Kimotho", genre: "Romance", description: "A story of love, difficult truths and the things people carry in silence.", status: "published", cover_url: "", source: "starter" }
];

const genres = ["All stories", "Romance", "Fiction", "Fantasy", "Mystery", "Thriller", "Poetry", "Young Adult", "Non-fiction"];
const MAX_MANUSCRIPT_SIZE = 50 * 1024 * 1024;
const ALLOWED_MANUSCRIPT_TYPES = [
  "application/pdf",
  "application/epub+zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];

function App() {
  const [books, setBooks] = useState(starterBooks);
  const [myBooks, setMyBooks] = useState([]);
  const [adminBooks, setAdminBooks] = useState([]);
  const [genre, setGenre] = useState("All stories");
  const [search, setSearch] = useState("");
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [view, setView] = useState("home");
  const [selectedBook, setSelectedBook] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [auth, setAuth] = useState({ email: "", password: "", name: "", role: "reader" });
  const [draft, setDraft] = useState({ title: "", genre: "Romance", description: "", cover_url: "" });
  const [manuscriptFile, setManuscriptFile] = useState(null);
  const [resetPassword, setResetPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) setNotice(error.message);
      setUser(data.session?.user ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      if (event === "PASSWORD_RECOVERY") {
        setResetPassword("");
        setConfirmPassword("");
        setView("resetPassword");
        setNotice("Choose a new password for your InkRoute account.");
      }
    });
    return () => {
      alive = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => { loadBooks(); }, []);

  useEffect(() => {
    if (user && supabase) loadProfile(user);
    else {
      setProfile(null);
      setMyBooks([]);
      setAdminBooks([]);
      if (["dashboard", "admin", "writer", "reader"].includes(view)) setView("home");
    }
  }, [user]);

  useEffect(() => {
    if (!profile) return;
    if (view === "dashboard") setView(dashboardForRole(profile.role));
    if (profile.role === "admin" && view === "admin") loadAdminBooks();
    if (profile.role === "writer" && view === "writer") loadMyBooks();
  }, [profile, view]);

  function dashboardForRole(role) {
    if (role === "admin") return "admin";
    if (role === "writer") return "writer";
    return "reader";
  }

  async function loadBooks() {
    if (!supabase) return;
    const { data, error } = await supabase.from("books")
      .select("id,title,author_name,genre,description,cover_url,status,manuscript_path,manuscript_name,manuscript_type")
      .eq("status", "published").order("created_at", { ascending: false });
    if (!error && data) {
      const mapped = data.map(b => ({ ...b, author: b.author_name, source: "database" }));
      setBooks([...mapped, ...starterBooks.filter(s => !mapped.some(b => b.title.toLowerCase() === s.title.toLowerCase()))]);
    } else if (error) setNotice(`Could not refresh the library: ${error.message}`);
  }

  async function loadProfile(currentUser) {
    setLoadingProfile(true);
    const { data, error } = await supabase.from("profiles").select("*").eq("id", currentUser.id).maybeSingle();
    if (error) setNotice(`Could not load your account profile: ${error.message}`);
    setProfile(data || null);
    setLoadingProfile(false);
    if (!data && !error) setNotice("Your account profile is not ready yet. Please refresh in a moment.");
  }

  async function loadMyBooks() {
    if (!supabase || !user) return;
    const { data, error } = await supabase.from("books")
      .select("id,title,genre,description,cover_url,status,rejection_reason,created_at,manuscript_path,manuscript_name,manuscript_type")
      .eq("author_id", user.id).order("created_at", { ascending: false });
    if (error) setNotice(error.message);
    else setMyBooks(data || []);
  }

  async function loadAdminBooks() {
    if (!supabase || profile?.role !== "admin") return;
    const { data, error } = await supabase.from("books")
      .select("id,title,author_name,author_id,genre,description,status,rejection_reason,created_at,manuscript_path,manuscript_name,manuscript_type")
      .order("created_at", { ascending: false });
    if (error) setNotice(`Could not load submissions: ${error.message}`);
    else setAdminBooks(data || []);
  }

  async function handleAuth(e) {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    if (!supabase) {
      setNotice("Connect Supabase first. Check your project environment variables.");
      setBusy(false);
      return;
    }

    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email: auth.email,
        password: auth.password,
        options: { data: { full_name: auth.name, role: auth.role } }
      });
      if (error) setNotice(error.message);
      else if (data.session) {
        setNotice("Your account has been created. Welcome to InkRoute Africa!");
        setView("home");
      } else {
        setNotice("Account created! Please check your email and verify your address before signing in.");
        setAuthMode("login");
        setView("auth");
      }
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: auth.email, password: auth.password
      });
      if (error) setNotice(error.message);
      else {
        const { data: accountProfile, error: profileError } = await supabase.from("profiles")
          .select("role,full_name").eq("id", data.user.id).maybeSingle();
        if (profileError) setNotice(profileError.message);
        else if (accountProfile) {
          setProfile(accountProfile);
          setView(dashboardForRole(accountProfile.role));
          setNotice(`Welcome back${accountProfile.full_name ? `, ${accountProfile.full_name}` : ""}.`);
        } else {
          setNotice("Your profile is still being created. Please refresh and sign in again.");
        }
      }
    }
    setBusy(false);
  }

  async function sendPasswordReset() {
    if (!supabase) return setNotice("Connect Supabase before requesting a password reset.");
    if (!auth.email.trim()) return setNotice("Enter your account email address first.");
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(auth.email.trim(), {
      redirectTo: window.location.origin
    });
    setNotice(error ? error.message : "If an account exists for that email, a password-reset link has been sent. Check your inbox and spam folder.");
    setBusy(false);
  }

  async function saveNewPassword(e) {
    e.preventDefault();
    if (!supabase) return;
    if (resetPassword.length < 6) return setNotice("Your password must contain at least 6 characters.");
    if (resetPassword !== confirmPassword) return setNotice("The passwords do not match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: resetPassword });
    if (error) setNotice(error.message);
    else {
      setNotice("Your password has been updated. You can now continue to InkRoute Africa.");
      setResetPassword("");
      setConfirmPassword("");
      if (user) setView(dashboardForRole(profile?.role || "reader"));
      else setView("auth");
    }
    setBusy(false);
  }

  async function updatePassword(e) {
    e.preventDefault();
    if (!supabase || !user) return;
    if (resetPassword.length < 6) return setNotice("Your new password must contain at least 6 characters.");
    if (resetPassword !== confirmPassword) return setNotice("The passwords do not match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: resetPassword });
    if (error) setNotice(error.message);
    else {
      setNotice("Your password has been changed successfully.");
      setResetPassword("");
      setConfirmPassword("");
    }
    setBusy(false);
  }

  async function submitBook(e) {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    if (!supabase || !user || !["writer", "admin"].includes(profile?.role)) {
      setNotice("You need a Writer or Admin account to submit a book.");
      setBusy(false);
      return;
    }
    if (!manuscriptFile) {
      setNotice("Please attach the complete manuscript (PDF, EPUB or DOCX) before submitting.");
      setBusy(false);
      return;
    }
    const extension = manuscriptFile.name.split(".").pop()?.toLowerCase();
    const allowedExtensions = ["pdf", "epub", "docx"];
    if (!allowedExtensions.includes(extension) || (manuscriptFile.type && !ALLOWED_MANUSCRIPT_TYPES.includes(manuscriptFile.type))) {
      setNotice("Unsupported file. Please upload a PDF, EPUB or DOCX manuscript.");
      setBusy(false);
      return;
    }
    if (manuscriptFile.size > MAX_MANUSCRIPT_SIZE) {
      setNotice("Your manuscript is larger than the 50 MB upload limit.");
      setBusy(false);
      return;
    }

    const safeName = manuscriptFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const filePath = `${user.id}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage.from("book-manuscripts").upload(filePath, manuscriptFile, {
      contentType: manuscriptFile.type || undefined,
      upsert: false
    });
    if (uploadError) {
      setNotice(`The manuscript could not be uploaded: ${uploadError.message}`);
      setBusy(false);
      return;
    }

    const payload = {
      ...draft,
      author_id: user.id,
      author_name: profile?.full_name || user.user_metadata?.full_name || user.email,
      status: "pending",
      manuscript_path: filePath,
      manuscript_name: manuscriptFile.name,
      manuscript_type: manuscriptFile.type || extension,
      manuscript_size: manuscriptFile.size
    };
    const { error } = await supabase.from("books").insert(payload);
    if (error) {
      await supabase.storage.from("book-manuscripts").remove([filePath]);
      setNotice(`The book details could not be saved: ${error.message}`);
    } else {
      setNotice("Your complete manuscript has been uploaded and submitted for review. It will appear publicly after approval.");
      setDraft({ title: "", genre: "Romance", description: "", cover_url: "" });
      setManuscriptFile(null);
      const fileInput = document.getElementById("manuscript-upload");
      if (fileInput) fileInput.value = "";
      await loadMyBooks();
      if (profile.role === "admin") await loadAdminBooks();
    }
    setBusy(false);
  }

  async function deleteBook(book) {
    if (!supabase || !window.confirm(`Delete “${book.title}”? This cannot be undone.`)) return;
    setBusy(true);
    if (book.manuscript_path) {
      const { error: fileError } = await supabase.storage.from("book-manuscripts").remove([book.manuscript_path]);
      if (fileError) {
        setNotice(`The manuscript file could not be deleted: ${fileError.message}. The book record was not deleted.`);
        setBusy(false);
        return;
      }
    }
    const { error } = await supabase.from("books").delete().eq("id", book.id);
    if (error) setNotice(`Could not delete the book: ${error.message}`);
    else {
      setNotice("The book and its uploaded manuscript have been deleted.");
      await Promise.all([loadMyBooks(), profile?.role === "admin" ? loadAdminBooks() : Promise.resolve(), loadBooks()]);
    }
    setBusy(false);
  }

  async function openManuscript(book) {
    if (!supabase || !book.manuscript_path) return setNotice("No manuscript file is attached to this book.");
    const { data, error } = await supabase.storage.from("book-manuscripts")
      .createSignedUrl(book.manuscript_path, 60 * 5);
    if (error) setNotice(`Could not open the manuscript: ${error.message}`);
    else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  function openBook(book) {
    if (!book.manuscript_path) {
      setNotice("The complete manuscript for this title is not available yet.");
      return;
    }
    setSelectedBook(book);
    setView("readingRoom");
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function reviewBook(bookId, status) {
    if (!supabase || profile?.role !== "admin") return;
    const reason = status === "rejected" ? window.prompt("Optional: explain why this submission was rejected.") : null;
    const update = { status, rejection_reason: reason || null };
    const { error } = await supabase.from("books").update(update).eq("id", bookId);
    if (error) setNotice(`Could not update submission: ${error.message}`);
    else {
      setNotice(status === "published" ? "Book approved and published." : "Book rejected.");
      await Promise.all([loadAdminBooks(), loadBooks()]);
    }
  }

  async function logout() {
    if (supabase) await supabase.auth.signOut();
    setProfile(null);
    setSelectedBook(null);
    setView("home");
    setNotice("You have signed out.");
  }

  const visibleBooks = useMemo(() => books.filter(b =>
    (genre === "All stories" || b.genre === genre) &&
    `${b.title} ${b.author} ${b.description}`.toLowerCase().includes(search.toLowerCase())
  ), [books, genre, search]);

  const nav = target => { setView(target); setMenuOpen(false); };
  const openDashboard = () => {
    if (!profile) { setNotice("Your account details are still loading. Please try again."); return; }
    nav(dashboardForRole(profile.role));
  };

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); nav("home"); setSelectedBook(null); }}>
        <span className="brand-mark"><Feather size={21}/></span>
        <span><b>InkRoute</b><small>AFRICA</small></span>
      </a>
      <button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle menu">{menuOpen ? <X/> : <Menu/>}</button>
      <nav className={menuOpen ? "nav-links open" : "nav-links"}>
        <button onClick={() => { nav("home"); setSelectedBook(null); }}>Explore</button>
        <button onClick={() => nav("community")}>Community</button>
        <button onClick={() => nav("competitions")}>Competitions</button>
        {user ? <><button onClick={openDashboard}>My dashboard</button><button className="nav-cta" onClick={logout}><LogOut size={15}/> Sign out</button></> :
          <button className="nav-cta" onClick={() => { setAuthMode("login"); nav("auth"); }}><LogIn size={15}/> Sign in</button>}
      </nav>
    </header>

    {notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice("")}><X size={16}/></button></div>}

    {view === "home" && <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">A HOME FOR AFRICAN STORIES</span>
          <h1>Every story deserves<br/><em>a place to belong.</em></h1>
          <p>Discover new voices, share the stories you write, and find your people along the way.</p>
          <div className="hero-actions"><button className="primary-btn" onClick={() => document.getElementById("library")?.scrollIntoView({ behavior: "smooth" })}>Explore the library <BookOpen size={17}/></button><button className="text-btn" onClick={() => { setAuthMode("signup"); nav("auth"); }}>Join the community <span>→</span></button></div>
          <div className="hero-note"><span className="tiny-dot"/> Read. Write. Connect.</div>
        </div>
        <div className="hero-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="book-stack"><div className="book book-back">STORIES<br/>UNFOLD</div><div className="book book-front"><span>INKROUTE<br/>AFRICA</span><Feather size={34}/><small>WORDS THAT<br/>BRING US HOME</small></div></div><span className="floating-note note-one">Your next favourite story</span><span className="floating-note note-two">Made for readers & writers</span></div>
      </section>
      <section className="values-strip"><div><BookOpen/><span><b>Discover</b><small>Stories across genres</small></span></div><div><Users/><span><b>Connect</b><small>Readers and writers together</small></span></div><div><Trophy/><span><b>Create</b><small>Challenges and competitions</small></span></div></section>
      <main id="library" className="library-section">
        <div className="section-heading"><div><span className="eyebrow">THE READING ROOM</span><h2>Find your next <em>favourite.</em></h2><p>Browse the shelves or follow the feeling.</p></div><div className="search-box"><Search size={17}/><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search books or authors"/></div></div>
        <div className="genre-tabs">{genres.map(g => <button key={g} className={genre === g ? "active" : ""} onClick={() => setGenre(g)}>{g}</button>)}</div>
        <div className="book-grid">{visibleBooks.map(book => <article className="book-card" key={book.id}>
          <div className="cover-placeholder"><div className="cover-lines"/><Feather size={27}/><span>{book.title}</span><small>{book.author}</small></div>
          <div className="book-info"><span className="book-genre">{book.genre}</span><h3>{book.title}</h3><p>by {book.author}</p><button onClick={() => openBook(book)}>Read book <span>→</span></button></div>
        </article>)}
        {!visibleBooks.length && <p className="empty-state">No books match that search yet. Try another genre or search term.</p>}</div>
      </main>
      <section className="join-banner"><div><span className="eyebrow">YOUR STORY STARTS HERE</span><h2>Read a little. Write a lot.<br/><em>Belong always.</em></h2></div><button className="light-btn" onClick={() => { setAuthMode("signup"); nav("auth"); }}>Create your free account <span>→</span></button></section>
    </>}

    {view === "readingRoom" && selectedBook && (
      <BookReader
        book={selectedBook}
        supabase={supabase}
        onClose={() => {
          setSelectedBook(null);
          setView("home");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    )}

    {view === "auth" && <main className="form-page"><div className="form-card"><span className="eyebrow">WELCOME TO INKROUTE</span><h1>{authMode === "login" ? "Good to have you back." : "Find your place here."}</h1><p>{authMode === "login" ? "Sign in to return to your reading and writing world." : "Create an account and join our growing community."}</p>
      <form onSubmit={handleAuth}>
        {authMode === "signup" && <><label>Your name<input required value={auth.name} onChange={e => setAuth({ ...auth, name: e.target.value })} placeholder="Full name"/></label><label>I am joining as<select value={auth.role} onChange={e => setAuth({ ...auth, role: e.target.value })}><option value="reader">Reader</option><option value="writer">Writer</option></select></label></>}
        <label>Email address<input required type="email" value={auth.email} onChange={e => setAuth({ ...auth, email: e.target.value })} placeholder="you@example.com"/></label>
        <label>Password<input required type="password" minLength="6" value={auth.password} onChange={e => setAuth({ ...auth, password: e.target.value })} placeholder="At least 6 characters"/></label>
        <button className="primary-btn full" disabled={busy}>{busy ? "Please wait…" : authMode === "login" ? "Sign in" : "Create account"}</button>
      </form>
      {authMode === "login" && <button className="forgot-password" type="button" onClick={sendPasswordReset} disabled={busy}>Forgot your password?</button>}
      <p className="switch-auth">{authMode === "login" ? "New to InkRoute?" : "Already have an account?"} <button onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")}>{authMode === "login" ? "Create an account" : "Sign in"}</button></p>
      {!isSupabaseConfigured && <p className="setup-hint">Demo preview: connect your Supabase project to activate account creation and sign-in.</p>}
    </div></main>}

    {view === "resetPassword" && <main className="form-page"><div className="form-card"><span className="eyebrow">ACCOUNT SECURITY</span><h1>Choose a new password.</h1><p>Use a password you have not used elsewhere.</p><form onSubmit={saveNewPassword}>
      <label>New password<input required type="password" minLength="6" value={resetPassword} onChange={e => setResetPassword(e.target.value)} placeholder="At least 6 characters"/></label>
      <label>Confirm new password<input required type="password" minLength="6" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Enter it again"/></label>
      <button className="primary-btn full" disabled={busy}>{busy ? "Updating…" : "Reset password"}</button>
    </form></div></main>}

    {view === "admin" && <main className="dashboard-page">
      <div className="dashboard-heading"><span className="eyebrow">INKROUTE CONTROL ROOM</span><h1>Administrator <em>dashboard.</em></h1><p>Welcome{profile?.full_name ? `, ${profile.full_name}` : ""}. Review submissions and oversee the publishing queue.</p></div>
      {profile?.role !== "admin" ? <AccessDenied onHome={() => nav("home")}/> : <>
        <div className="stats-grid">
          <Stat icon={<Library/>} label="All submissions" value={adminBooks.length}/>
          <Stat icon={<Clock/>} label="Awaiting review" value={adminBooks.filter(b => b.status === "pending").length}/>
          <Stat icon={<CheckCircle/>} label="Published" value={adminBooks.filter(b => b.status === "published").length}/>
          <Stat icon={<XCircle/>} label="Rejected" value={adminBooks.filter(b => b.status === "rejected").length}/>
        </div>
        <section className="panel admin-panel">
          <div className="panel-heading"><div><h2><ShieldCheck size={20}/> Book submissions</h2><p className="muted">Approve a submission to make it visible in the public library.</p></div><button className="secondary-btn" onClick={loadAdminBooks}><RefreshCw size={15}/> Refresh</button></div>
          {!adminBooks.length ? <p className="empty-state">No book submissions found yet.</p> : <div className="submission-list">
            {adminBooks.map(book => <article className="submission-card" key={book.id}>
              <div className="submission-main"><span className={`status-pill ${book.status}`}>{book.status}</span><h3>{book.title}</h3><p>By {book.author_name} · {book.genre}</p><p className="submission-description">{book.description}</p>{book.manuscript_name && <p className="file-attached"><FileText size={15}/> {book.manuscript_name}</p>}{book.rejection_reason && <small>Reason: {book.rejection_reason}</small>}</div>
              <div className="submission-actions">{book.manuscript_path && <button className="secondary-btn" onClick={() => openManuscript(book)}><Download size={15}/> Manuscript</button>}{book.status === "pending" && <><button className="approve-btn" onClick={() => reviewBook(book.id, "published")}><CheckCircle size={15}/> Approve</button><button className="reject-btn" onClick={() => reviewBook(book.id, "rejected")}><XCircle size={15}/> Reject</button></>}<button className="reject-btn" onClick={() => deleteBook(book)} disabled={busy}><Trash2 size={15}/> Delete</button></div>
            </article>)}
          </div>}
        </section>
        <PasswordPanel resetPassword={resetPassword} setResetPassword={setResetPassword} confirmPassword={confirmPassword} setConfirmPassword={setConfirmPassword} onSubmit={updatePassword} busy={busy}/>
      </>}
    </main>}

    {view === "writer" && <main className="dashboard-page">
      <div className="dashboard-heading"><span className="eyebrow">AUTHOR STUDIO</span><h1>Your stories, <em>your space.</em></h1><p>Welcome{profile?.full_name ? `, ${profile.full_name}` : ""}. Upload your complete manuscript and follow its publication progress.</p></div>
      {profile?.role !== "writer" && profile?.role !== "admin" ? <AccessDenied onHome={() => nav("home")}/> : <div className="dashboard-grid">
        <section className="panel"><h2><Plus size={19}/> Submit a book</h2><p className="muted">Attach the complete manuscript. New submissions are reviewed before publication.</p>
          <form onSubmit={submitBook}><label>Book title<input required value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="Enter your book title"/></label><label>Genre<select value={draft.genre} onChange={e => setDraft({ ...draft, genre: e.target.value })}>{genres.slice(1).map(g => <option key={g}>{g}</option>)}</select></label><label>Short description<textarea required rows="4" value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} placeholder="Tell readers what your book is about"/></label><label>Cover image URL <span className="muted">(optional)</span><input value={draft.cover_url} onChange={e => setDraft({ ...draft, cover_url: e.target.value })} placeholder="https://..."/></label>
            <label>Complete manuscript <span className="muted">(PDF, EPUB or DOCX · max 50 MB)</span><input id="manuscript-upload" type="file" accept=".pdf,.epub,.docx,application/pdf,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required onChange={e => setManuscriptFile(e.target.files?.[0] || null)}/></label>
            {manuscriptFile && <p className="file-attached"><FileText size={16}/> {manuscriptFile.name} · {(manuscriptFile.size / (1024 * 1024)).toFixed(2)} MB</p>}
            <button className="primary-btn full" disabled={busy}>{busy ? "Uploading manuscript…" : "Upload and submit for approval"}</button>
          </form>
        </section>
        <section className="panel side-panel"><h2><BookMarked size={19}/> My submissions</h2><button className="secondary-btn" onClick={loadMyBooks}><RefreshCw size={15}/> Refresh</button>
          {!myBooks.length ? <p className="empty-state">You haven't submitted a book yet.</p> : myBooks.map(book => <div className="my-book-row" key={book.id}><div><b>{book.title}</b><small>{book.genre}{book.manuscript_name ? ` · ${book.manuscript_name}` : ""}</small>{book.rejection_reason && <small>Reason: {book.rejection_reason}</small>}</div><div className="my-book-actions"><span className={`status-pill ${book.status}`}>{book.status}</span>{book.manuscript_path && <button className="icon-action" title="Open manuscript" onClick={() => openManuscript(book)}><Download size={16}/></button>}<button className="icon-action danger" title="Delete book" onClick={() => deleteBook(book)} disabled={busy}><Trash2 size={16}/></button></div></div>)}
          <div className="future-feature"><MessageCircle/><div><b>Coming next</b><small>Chapter-by-chapter publishing, author profiles and readership insights.</small></div></div>
        </section>
      </div>}
      <PasswordPanel resetPassword={resetPassword} setResetPassword={setResetPassword} confirmPassword={confirmPassword} setConfirmPassword={setConfirmPassword} onSubmit={updatePassword} busy={busy}/>
    </main>}

    {view === "reader" && <main className="dashboard-page">
      <div className="dashboard-heading"><span className="eyebrow">READER'S NOOK</span><h1>Your reading <em>journey.</em></h1><p>Welcome{profile?.full_name ? `, ${profile.full_name}` : ""}. Discover stories and build your own reading shelf.</p></div>
      {profile?.role !== "reader" ? <AccessDenied onHome={() => nav("home")}/> : <div className="reader-welcome panel">
        <BookOpen size={30}/><h2>Your library is waiting.</h2><p>Browse the public catalogue, explore genres and find a story to settle into.</p><button className="primary-btn" onClick={() => nav("home")}>Explore published books <BookOpen size={16}/></button>
        <p className="muted">Saved books, reading progress, reviews and author follows will be added in the next development phase.</p>
      </div>}
      <PasswordPanel resetPassword={resetPassword} setResetPassword={setResetPassword} confirmPassword={confirmPassword} setConfirmPassword={setConfirmPassword} onSubmit={updatePassword} busy={busy}/>
    </main>}

    {view === "community" && <InfoPage icon={<Users/>} title="Stories are better together." text="Book clubs, genre circles and chapter-by-chapter discussions are part of the InkRoute community. Discussion rooms are on our development roadmap." action="Explore the library" onAction={() => nav("home")}/>}
    {view === "competitions" && <InfoPage icon={<Trophy/>} title="A little friendly competition." text="Writing prompts, themed challenges, reader voting and a community leaderboard are planned for a future release." action="Back to the library" onAction={() => nav("home")}/>}
    <footer><div className="footer-brand"><Feather/><b>InkRoute Africa</b></div><p>A home for stories, readers and writers.</p><small>© {new Date().getFullYear()} InkRoute Africa. Built for stories that deserve to be read.</small></footer>
  </div>;
}

function PasswordPanel({ resetPassword, setResetPassword, confirmPassword, setConfirmPassword, onSubmit, busy }) {
  return <section className="panel password-panel"><h2><KeyRound size={19}/> Change your password</h2><p className="muted">Update your account password at any time.</p><form onSubmit={onSubmit} className="password-form">
    <label>New password<input type="password" minLength="6" required value={resetPassword} onChange={e => setResetPassword(e.target.value)} placeholder="At least 6 characters"/></label>
    <label>Confirm new password<input type="password" minLength="6" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Enter it again"/></label>
    <button className="primary-btn" disabled={busy}>{busy ? "Updating…" : "Change password"}</button>
  </form></section>;
}

function Stat({ icon, label, value }) {
  return <div className="stat-card"><span>{icon}</span><div><small>{label}</small><b>{value}</b></div></div>;
}

function AccessDenied({ onHome }) {
  return <section className="panel"><h2>Access restricted</h2><p>Your account does not have permission to view this dashboard.</p><button className="primary-btn" onClick={onHome}>Return home</button></section>;
}

function InfoPage({ icon, title, text, action, onAction }) {
  return <main className="info-page"><div className="info-icon">{icon}</div><span className="eyebrow">INKROUTE AFRICA COMMUNITY</span><h1>{title}</h1><p>{text}</p><button className="primary-btn" onClick={onAction}>{action} →</button></main>;
}

export default App;
