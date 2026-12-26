// "#/books": free books and your own book server. It opens with the search field, a short row of good first
// books and the catalogues. Nothing is asked of any library until something is pressed.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { said } from "../../lib/feeds/server";
import { keepSecret, originOf, secretFor } from "../../lib/opds/client";
import { FIRST_BOOKS, gutenberg, MEMBER, SOURCES, type Source } from "../../lib/opds/catalogues";
import type { Entry } from "../../lib/opds/parse";
import { addFeed, listFeeds, removeFeed } from "../../lib/study";
import { useLive } from "../deps";
import { Icon } from "../icons";
import { hrefFor, navigate, parseHash } from "../router";
import { toast } from "../toast";
import { Detail, type Picked } from "./Detail";
import { join, searchAt, type Hit } from "./search";
import { Rows, Shelf } from "./Shelf";
import "./books.css";

const books = (params: Record<string, string>) => `${hrefFor.books()}?${new URLSearchParams(params)}`;
const ownSource = (f: { id: string; url: string; title: string }): Source => ({ id: f.id, name: f.title, about: f.url, url: f.url, search: "", searchable: true });
const isMember = () => !!secretFor(MEMBER.url);
/** Is this list at an address the source itself is at? Only then does it go by the source's name, and open unasked. */
const belongs = (s: Source, list: string) => [s.url, s.search].some((u) => !!originOf(u) && originOf(u) === originOf(list));

export function Books() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  const params = parseHash(hash).params;
  const q = params.get("q") ?? "", list = params.get("list") ?? "", from = params.get("from") ?? "";
  const saved = useLive(async () => (await listFeeds()).filter((f) => f.kind === "opds").map(ownSource), [], null);
  const servers = saved ?? [];
  // Addresses the person said to open, while this screen is there.
  const [allowed, setAllowed] = useState<string[]>([]);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [typed, setTyped] = useState(q);
  useEffect(() => { setPicked(null); setTyped(q); }, [hash]); // eslint-disable-line react-hooks/exhaustive-deps

  const member = isMember();
  const all = [...SOURCES.map((s) => (s.id === "standard" && member ? MEMBER : s)), ...servers];
  // An address in a link is anybody's: it opens by itself only where it belongs to the source it names.
  const known = all.find((s) => s.id === from && belongs(s, list));
  const source = known ?? { id: "other", name: "This catalogue", about: "", url: list, search: "", searchable: false };
  const open = (s: Source, url = s.url) => navigate(books({ list: url, from: s.id }));
  const search = (e: FormEvent) => {
    e.preventDefault();
    if (typed.trim()) navigate(books({ q: typed.trim() }));
  };

  return (
    <main className="wrap page books">
      <h1>{list ? source.name : "Free books"}</h1>
      {picked && <Detail key={picked.entry.id + picked.entry.href} picked={picked} onBack={() => setPicked(null)} />}
      {/* Kept while a book is open, so that Back finds the list as it was. */}
      <div hidden={!!picked}>
        {(q || list) && <p><a className="btn ghost" href={hrefFor.books()}><Icon name="back" />All libraries</a></p>}
        {!list && (
          <form className="urlrow bk-search" role="search" onSubmit={search}>
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Title or author" aria-label="Search free books" />
            <button className="btn primary" type="submit">Search</button>
          </form>
        )}
        {list && !known && !allowed.includes(list) && !allowed.includes(originOf(list)) ? (saved && <Ask list={list} onOpen={() => setAllowed([...allowed, originOf(list) || list])} />)
          : list ? <Shelf key={list} url={list} source={source} onBook={(entry) => setPicked({ entry, source })} onFolder={(e) => open(known ?? source, e.href)} />
          : q ? <Results key={q} words={q} sources={all.filter((s) => s.searchable)} onBook={setPicked} onMore={open} />
            : <Start servers={servers} onOpen={open} onBook={setPicked} />}
      </div>
    </main>
  );
}

function Ask({ list, onOpen }: { list: string; onOpen: () => void }) {
  const host = originOf(list) ? new URL(originOf(list)).host : list;
  return (
    <div className="card panel bk-signin">
      <p>This would open a catalogue at <b>{host}</b>, which isn’t one of your libraries. Open it only if you know it.</p>
      {secretFor(list) && <p className="note">The password you saved for this address goes with the request.</p>}
      <button type="button" className="btn primary" onClick={onOpen}>Open it</button>
    </div>
  );
}

function Results({ words, sources, onBook, onMore }: { words: string; sources: Source[]; onBook: (p: Picked) => void; onMore: (s: Source, url: string) => void }) {
  const [hits, setHits] = useState<Hit[]>([]);
  const [done, setDone] = useState<Record<string, { url?: string; error?: string; count?: number }>>({});
  const asked = useRef(new Set<string>());
  const stop = useRef(new AbortController());
  useEffect(() => {
    if (stop.current.signal.aborted) { stop.current = new AbortController(); asked.current.clear(); }
    return () => stop.current.abort();
  }, []);
  const ids = sources.map((s) => s.id).join();
  useEffect(() => {
    const { signal } = stop.current;
    for (const s of sources) {
      if (asked.current.has(s.id)) continue;
      asked.current.add(s.id);
      searchAt(s, words, signal).then(({ url, entries }) => {
        if (signal.aborted) return;
        setHits((h) => join(h, entries, s));
        setDone((d) => ({ ...d, [s.id]: { url, count: entries.filter((e) => e.type === "book").length } }));
      }, (e) => { if (!signal.aborted) setDone((d) => ({ ...d, [s.id]: { error: said(e) } })); });
    }
  }, [ids, words]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = sources.filter((s) => !done[s.id]);
  return (
    <section aria-label="Results" aria-busy={waiting.length > 0}>
      <p className="note" role="status">{waiting.length ? `Still asking ${waiting.map((s) => s.name).join(", ")}. Some take ten seconds.` : `${hits.length} ${hits.length === 1 ? "book" : "books"} found.`}</p>
      <Rows onBook={(entry) => onBook({ entry, source: hits.find((h) => h.entry === entry)!.source })}
        entries={hits.map((h) => ({ entry: h.entry, note: [h.entry.authors.join(", "), [h.source.name, ...h.also].join(", ")].filter(Boolean).join(" · ") }))} />
      <ul className="bk-where">
        {sources.map((s) => done[s.id] && (
          <li key={s.id} className="note">
            {done[s.id].error ? <>{s.name}: {done[s.id].error}</>
              : done[s.id].count ? <button type="button" className="linkish" onClick={() => onMore(s, done[s.id].url!)}>More from {s.name}</button>
                : <>{s.name}: nothing.</>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Start({ servers, onOpen, onBook }: { servers: Source[]; onOpen: (s: Source) => void; onBook: (p: Picked) => void }) {
  const first = (f: (typeof FIRST_BOOKS)[number]) => {
    if (!f.id) return navigate(books({ q: f.search! }));
    const { url, page } = gutenberg(f.id);
    const entry: Entry = { type: "book", id: String(f.id), title: f.title, authors: [f.author], summary: "", language: "", rights: "", cover: "", href: url, page, gets: [] };
    onBook({ entry, source: SOURCES[0] });
  };
  const member = isMember();
  return (
    <>
      <h2>Good first books</h2>
      <ul className="bk-first">
        {FIRST_BOOKS.map((f) => (
          <li key={f.title}>
            <button type="button" className="bk-row" onClick={() => first(f)}>
              <b lang={f.lang}>{f.title}</b>
              <span className="muted">{[f.author, f.why].filter(Boolean).join(" · ")}</span>
            </button>
          </li>
        ))}
      </ul>

      <h2>Libraries</h2>
      <ul className="bk-list">
        {SOURCES.map((s) => (
          <li key={s.id}>
            <button type="button" className="bk-row" onClick={() => onOpen(s.id === "standard" && member ? MEMBER : s)}>
              <b>{s.name}</b><span className="muted">{s.about}</span>
            </button>
          </li>
        ))}
      </ul>
      <Membership />
      <OwnServer servers={servers} onOpen={onOpen} />
    </>
  );
}

function Membership() {
  const [on, setOn] = useState(isMember);
  const [email, setEmail] = useState("");
  const save = (e: FormEvent) => {
    e.preventDefault();
    keepSecret(MEMBER.url, { user: email.trim(), password: "" });
    setOn(true);
  };
  return (
    <details className="adv">
      <summary>I’m a Standard Ebooks member</summary>
      {on ? <p className="bk-acts">Your e-mail is kept on this device. <button type="button" className="btn" onClick={() => { keepSecret(MEMBER.url, null); setOn(false); }}>Forget it</button></p> : (
        <form className="urlrow" onSubmit={save}>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your membership e-mail" aria-label="Your membership e-mail" required />
          <button className="btn" type="submit">Use it</button>
        </form>
      )}
    </details>
  );
}

function OwnServer({ servers, onOpen }: { servers: Source[]; onOpen: (s: Source) => void }) {
  const [address, setAddress] = useState("");
  const [name, setName] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  async function add(e: FormEvent) {
    e.preventDefault();
    let url: URL;
    try { url = new URL(address.trim()); } catch { return toast("Use a full address, starting with http:// or https://", true); }
    if (user.trim() || password) keepSecret(url.href, { user: user.trim(), password });
    await addFeed({ url: url.href, kind: "opds", title: name.trim() || url.host });
    setAddress(""); setName(""); setUser(""); setPassword("");
  }
  async function remove(s: Source) {
    const feed = (await listFeeds()).find((f) => f.id === s.id);
    if (!feed) return;
    const secret = secretFor(s.url);
    await removeFeed(s.id);
    keepSecret(s.url, null);
    toast(`Removed ${s.name}`, false, { label: "Undo", run: () => { keepSecret(s.url, secret); void addFeed(feed); } });
  }
  return (
    <>
      {servers.length > 0 && <>
        <h2>Your servers</h2>
        <ul className="bk-list">
          {servers.map((s) => (
            <li key={s.id} className="bk-server">
              <button type="button" className="bk-row" onClick={() => onOpen(s)}><b>{s.name}</b><span className="muted">{s.about}</span></button>
              <button type="button" className="btn ghost icon" aria-label={`Remove ${s.name}`} title="Remove" onClick={() => void remove(s)}><Icon name="x" /></button>
            </li>
          ))}
        </ul>
      </>}
      <details className="adv">
        <summary>Add your own book server</summary>
        <p className="note">calibre, Komga, Kavita or any OPDS address. A server at home can’t be reached by a Paperdesk on the internet, only by one you run yourself and have told about it.</p>
        <form className="bk-form" onSubmit={(e) => void add(e)}>
          <label className="field">Address<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://books.example.org/opds" autoCapitalize="none" spellCheck={false} required /></label>
          <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Optional" /></label>
          <label className="field">User name<input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" autoCapitalize="none" /></label>
          <label className="field">Password (can be empty)<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></label>
          <p className="note">The password stays on this device.</p>
          <button type="submit" className="btn">Add server</button>
        </form>
      </details>
    </>
  );
}

export default Books;
