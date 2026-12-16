import React, { useEffect, useMemo, useState } from "react";
import { supabase, isSupabaseConfigured } from "./supabase";
import { BookOpen, Search, Menu, X, Feather, Users, Trophy, Bookmark, LogIn, Plus, LogOut, Library, MessageCircle } from "lucide-react";

const starterBooks = [
  { id: "almost-then-always", title: "Almost, Then Always", author: "Esther Grace Kimotho", genre: "Romance", description: "A story about longing, timing and the quiet ways love changes us.", status: "published", cover_url: "", source: "starter" },
  { id: "fallen", title: "Fallen", author: "Esther Grace Kimotho", genre: "Romance", description: "A story of love, difficult truths and the things people carry in silence.", status: "published", cover_url: "", source: "starter" }
];
const genres = ["All stories", "Romance", "Fiction", "Fantasy", "Mystery", "Thriller", "Poetry", "Young Adult", "非-fiction"];

function App() {
  const [books, setBooks] = useState(starterBooks);
  const [genre, setGenre] = useState("All stories");
  const [search, setSearch] = useState("");
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [view, setView] = useState("home");
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [authMode, setAuthMode] = useState("login");
  const [auth, setAuth] = useState({ email: "", password: "", name: "", role: "reader" });
  const [draft, setDraft] = useState({ title: "", genre: "Romance", description: "", cover_url: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase) return;
    loadBooks();
  }, []);

  useEffect(() => {
    if (user && supabase) loadProfile();
    else setProfile(null);
  }, [user]);

  async function loadBooks() {
    const { data, error } = await supabase.from("books")
      .select("id,title,author_name,genre,description,cover_url,status")
      .eq("status", "published").order("created_at", { ascending: false });
    if (!error && data) {
      const mapped = data.map(b => ({ ...b, author: b.author_name, source: "database" }));
      setBooks([...mapped, ...starterBooks.filter(s => !mapped.some(b => b.title.toLowerCase() === s.title.toLowerCase()))]);
    }
  }

  async function loadProfile() {
    const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
    setProfile(data);
  }

  async function handleAuth(e) {
    e.preventDefault(); setBusy(true); setNotice("");
    if (!supabase) { setNotice("Connect Supabase first. Follow the setup guide in README.md."); setBusy(false); return; }
    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({
        email: auth.email, password: auth.password,
        options: { data: { full_name: auth.name, role: auth.role } }
      });
      if (error) setNotice(error.message);
      else {
        if (data.user) await supabase.from("profiles").upsert({ id: data.user.id, full_name: auth.name, role: auth.role });
        setNotice("Account created. Check your email if confirmation is enabled.");
        setView("home");
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email: auth.email, password: auth.password });
      if (error) setNotice(error.message); else { setNotice("Welcome back."); setView("dashboard"); }
    }
    setBusy(false);
  }

  async function submitBook(e) {
    e.preventDefault(); setBusy(true); setNotice("");
    if (!supabase || !user) { setNotice("Please connect Supabase and sign in before submitting a book."); setBusy(false); return; }
    const payload = { ...draft, author_id: user.id, author_name: profile?.full_name || user.user_metadata?.full_name || user.email, status: "pending" };
    const { error } = await supabase.from("books").insert(payload);
    setNotice(error ? error.message : "Your book has been submitted for review. It will appear publicly after approval.");
    if (!error) setDraft({ title: "", genre: "Romance", description: "", cover_url: "" });
    setBusy(false);
  }

  async function logout() { if (supabase) await supabase.auth.signOut(); setView("home"); setNotice("You have signed out."); }

  const visibleBooks = useMemo(() => books.filter(b =>
    (genre === "All stories" || b.genre === genre) &&
    `${b.title} ${b.author} ${b.description}`.toLowerCase().includes(search.toLowerCase())
  ), [books, genre, search]);

  const nav = (target) => { setView(target); setMenuOpen(false); };
  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" onClick={e => {e.preventDefault(); nav("home");}}>
        <span className="brand-mark"><Feather size={21}/></span>
        <span><b>InkRoute</b><small>AFRICA</small></span>
      </a>
      <button className="mobile-menu" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle menu">{menuOpen ? <X/> : <Menu/>}</button>
      <nav className={menuOpen ? "nav-links open" : "nav-links"}>
        <button onClick={() => nav("home")}>Explore</button>
        <button onClick={() => nav("community")}>Community</button>
        <button onClick={() => nav("competitions")}>Competitions</button>
        {user ? <><button onClick={() => nav("dashboard")}>My dashboard</button><button className="nav-cta" onClick={logout}><LogOut size={15}/> Sign out</button></> :
          <button className="nav-cta" onClick={() => {setAuthMode("login"); nav("auth");}}><LogIn size={15}/> Sign in</button>}
      </nav>
    </header>

    {notice && <div className="notice"><span>{notice}</span><button onClick={() => setNotice("")}><X size={16}/></button></div>}

    {view === "home" && <>
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">A HOME FOR AFRICAN STORIES</span>
          <h1>Every story deserves<br/><em>a place to belong.</em></h1>
          <p>Discover new voices, share the stories you write, and find your people along the way.</p>
          <div className="hero-actions"><button className="primary-btn" onClick={() => document.getElementById("library")?.scrollIntoView({behavior:"smooth"})}>Explore the library <BookOpen size={17}/></button><button className="text-btn" onClick={() => {setAuthMode("signup"); nav("auth");}}>Join the community <span>→</span></button></div>
          <div className="hero-note"><span className="tiny-dot"/> Read. Write. Connect.</div>
        </div>
        <div className="hero-art"><div className="art-orbit orbit-one"/><div className="art-orbit orbit-two"/><div className="book-stack"><div className="book book-back">STORIES<br/>UNFOLD</div><div className="book book-front"><span>INKROUTE<br/>AFRICA</span><Feather size={34}/><small>WORDS THAT<br/>BRING US HOME</small></div></div><span className="floating-note note-one">Your next favourite story</span><span className="floating-note note-two">Made for readers & writers</span></div>
      </section>
      <section className="values-strip"><div><BookOpen/><span><b>Discover</b><small>Stories across genres</small></span></div><div><Users/><span><b>Connect</b><small>Readers and writers together</small></span></div><div><Trophy/><span><b>Create</b><small>Challenges and competitions</small></span></div></section>
      <main id="library" className="library-section">
        <div className="section-heading"><div><span className="eyebrow">THE READING ROOM</span><h2>Find your next <em>favourite.</em></h2><p>Browse the shelves or follow the feeling.</p></div><div className="search-box"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search books or authors"/></div></div>
        <div className="genre-tabs">{genres.map(g=><button key={g} className={genre===g?"active":""} onClick={()=>setGenre(g)}>{g}</button>)}</div>
        <div className="book-grid">{visibleBooks.map(book=><article className="book-card" key={book.id}>
          <div className="cover-placeholder"><div className="cover-lines"/><Feather size={27}/><span>{book.title}</span><small>{book.author}</small></div>
          <div className="book-info"><span className="book-genre">{book.genre}</span><h3>{book.title}</h3><p>by {book.author}</p><button onClick={() => setNotice("The reading experience will be added in the next development phase.")}>View book <span>↗</span></button></div>
        </article>)}
        {!visibleBooks.length && <p className="empty-state">No books match that search yet. Try another genre or search term.</p>}</div>
      </main>
      <section className="join-banner"><div><span className="eyebrow">YOUR STORY STARTS HERE</span><h2>Read a little. Write a lot.<br/><em>Belong always.</em></h2></div><button className="light-btn" onClick={() => {setAuthMode("signup"); nav("auth");}}>Create your free account <span>→</span></button></section>
    </>}

    {view === "auth" && <main className="form-page"><div className="form-card"><span className="eyebrow">WELCOME TO INKROUTE</span><h1>{authMode === "login" ? "Good to have you back." : "Find your place here."}</h1><p>{authMode === "login" ? "Sign in to return to your reading and writing world." : "Create an account and join our growing community."}</p>
      <form onSubmit={handleAuth}>
        {authMode === "signup" && <><label>Your name<input required value={auth.name} onChange={e=>setAuth({...auth,name:e.target.value})} placeholder="Full name"/></label><label>I am joining as<select value={auth.role} onChange={e=>setAuth({...auth,role:e.target.value})}><option value="reader">Reader</option><option value="writer">Writer</option></select></label></>}
        <label>Email address<input required type="email" value={auth.email} onChange={e=>setAuth({...auth,email:e.target.value})} placeholder="you@example.com"/></label>
        <label>Password<input required type="password" minLength="6" value={auth.password} onChange={e=>setAuth({...auth,password:e.target.value})} placeholder="At least 6 characters"/></label>
        <button className="primary-btn full" disabled={busy}>{busy ? "Please wait…" : authMode === "login" ? "Sign in" : "Create account"}</button>
      </form>
      <p className="switch-auth">{authMode === "login" ? "New to InkRoute?" : "Already have an account?"} <button onClick={() => setAuthMode(authMode === "login" ? "signup" : "login")}>{authMode === "login" ? "Create an account" : "Sign in"}</button></p>
      {!isSupabaseConfigured && <p className="setup-hint">Demo preview: connect your Supabase project to activate account creation and sign-in.</p>}
    </div></main>}

    {view === "dashboard" && <main className="dashboard-page"><div className="dashboard-heading"><span className="eyebrow">AUTHOR STUDIO</span><h1>Your stories, <em>your space.</em></h1><p>Welcome{profile?.full_name ? `, ${profile.full_name}` : ""}. Submit a new book for review or manage your writing journey.</p></div>
      <div className="dashboard-grid"><section className="panel"><h2><Plus size={19}/> Submit a book</h2><p className="muted">All new submissions are reviewed before appearing in the public library.</p>
        <form onSubmit={submitBook}><label>Book title<input required value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} placeholder="Enter your book title"/></label><label>Genre<select value={draft.genre} onChange={e=>setDraft({...draft,genre:e.target.value})}>{genres.slice(1).map(g=><option key={g}>{g}</option>)}</select></label><label>Short description<textarea required rows="4" value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} placeholder="Tell readers what your book is about"/></label><label>Cover image URL <span className="muted">(optional for now)</span><input value={draft.cover_url} onChange={e=>setDraft({...draft,cover_url:e.target.value})} placeholder="https://..."/></label><button className="primary-btn full" disabled={busy}>{busy ? "Submitting…" : "Submit for approval"}</button></form>
      </section><section className="panel side-panel"><h2><Library size={19}/> Your publishing checklist</h2><div className="check-row"><span>01</span><div><b>Complete your author profile</b><small>Add a short bio and profile photo.</small></div></div><div className="check-row"><span>02</span><div><b>Prepare your manuscript</b><small>We'll add chapter and file uploads next.</small></div></div><div className="check-row"><span>03</span><div><b>Submit for review</b><small>Your book appears after admin approval.</small></div></div><div className="future-feature"><MessageCircle/><div><b>Coming in the next phases</b><small>Book discussions, reader subscriptions, writing competitions and chapter publishing.</small></div></div></section></div>
    </main>}

    {view === "community" && <InfoPage icon={<Users/>} title="Stories are better together." text="Book clubs, genre circles and chapter-by-chapter discussions are part of the InkRoute community. Discussion rooms are on our development roadmap." action="Explore the library" onAction={()=>nav("home")}/>}
    {view === "competitions" && <InfoPage icon={<Trophy/>} title="A little friendly competition." text="Writing prompts, themed challenges, reader voting and a community leaderboard are planned for a future release." action="Back to the library" onAction={()=>nav("home")}/>}
    <footer><div className="footer-brand"><Feather/><b>InkRoute Africa</b></div><p>A home for stories, readers and writers.</p><small>© {new Date().getFullYear()} InkRoute Africa. Built for stories that deserve to be read.</small></footer>
  </div>;
}

function InfoPage({icon,title,text,action,onAction}) {
  return <main className="info-page"><div className="info-icon">{icon}</div><span className="eyebrow">INKROUTE AFRICA COMMUNITY</span><h1>{title}</h1><p>{text}</p><button className="primary-btn" onClick={onAction}>{action} →</button></main>;
}
export default App;
