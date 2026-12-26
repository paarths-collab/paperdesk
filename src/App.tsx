import { Suspense, useEffect, useLayoutEffect, type ReactNode } from "react";
import { applyAppearance, mirrorAppearance, readerScreen } from "./ui/deps";
import { useLoadedSettings } from "./ui/common";
import { hrefFor, navigate, useRoute, type Route, type RouteName } from "./ui/router";
import { Shell } from "./ui/Shell";
import { Home } from "./ui/Home";
import { Library } from "./ui/Library";
import { Details } from "./ui/Details";
import { Add } from "./ui/Add";
import { Settings } from "./ui/Settings";
import { Capture } from "./ui/Capture";
import { Continue } from "./ui/Continue";
import { NotFound } from "./ui/Pages";
import { Recovery } from "./ui/Recovery";
import { FileDrop } from "./ui/FileDrop";
import { Toaster } from "./ui/toast";
import { UpdateToast } from "./ui/pwa";
import { QuickKey } from "./ui/explore/QuickKey";
import { Reminding } from "./ui/actions/Reminding";
import { retryableLazy, WorkspaceBoundary } from "./ui/WorkspaceBoundary";

// The notes screen brings the editor with it, so it is loaded only when it is opened.
const notesScreen = retryableLazy(() => import("./ui/Notes"));
function NotesRoute({ route }: { route: Route }) {
  const Notes = notesScreen.get();
  return <Suspense fallback={NotesLoading}><Notes route={route} /></Suspense>;
}
const practiceScreen = retryableLazy(() => import("./ui/practice/Practice"));
function PracticeRoute({ route }: { route: Route }) {
  const Practice = practiceScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Practice</h1></main>}><Practice route={route} /></Suspense>;
}
const exploreScreen = retryableLazy(() => import("./ui/explore/Explore"));
function ExploreRoute({ route }: { route: Route }) {
  const Explore = exploreScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Explore</h1></main>}><Explore route={route} /></Suspense>;
}
const mapScreen = retryableLazy(() => import("./ui/map/MapScreen"));
function MapRoute({ route }: { route: Route }) {
  const MapScreen = mapScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Your ideas</h1></main>}><MapScreen route={route} /></Suspense>;
}
const doublesScreen = retryableLazy(() => import("./ui/Duplicates"));
function DoublesRoute() {
  const Duplicates = doublesScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Doubles</h1></main>}><Duplicates /></Suspense>;
}
const actionsScreen = retryableLazy(() => import("./ui/actions/Actions"));
function ActionsRoute() {
  const Actions = actionsScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Actions</h1></main>}><Actions /></Suspense>;
}
const insightsScreen = retryableLazy(() => import("./ui/insights/Insights"));
function InsightsRoute({ route }: { route: Route }) {
  const Insights = insightsScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Insights</h1></main>}><Insights route={route} /></Suspense>;
}
const bringScreen = retryableLazy(() => import("./ui/bring/Bring"));
function BringRoute() {
  const Bring = bringScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>From another reader</h1></main>}><Bring /></Suspense>;
}
const setupScreen = retryableLazy(() => import("./ui/setup/Setup"));
function SetupRoute() {
  const Setup = setupScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true" />}><Setup /></Suspense>;
}
const lettersScreen = retryableLazy(() => import("./ui/Letters"));
function LettersRoute() {
  const Letters = lettersScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Letters</h1></main>}><Letters /></Suspense>;
}
const followingScreen = retryableLazy(() => import("./ui/Following"));
function FollowingRoute() {
  const Following = followingScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Following</h1></main>}><Following /></Suspense>;
}
const booksScreen = retryableLazy(() => import("./ui/books/Books"));
function BooksRoute() {
  const Books = booksScreen.get();
  return <Suspense fallback={<main className="wrap page" aria-busy="true"><h1>Free books</h1></main>}><Books /></Suspense>;
}
function ReadRoute({ docId }: { docId: string }) {
  const ReaderScreen = readerScreen.get();
  return <Suspense fallback={<div className="rd rd-loading" aria-busy="true"><p>Opening your reading…</p></div>}><ReaderScreen key={docId} docId={docId} /></Suspense>;
}
/** Loads a screen that couldn't be loaded once more. */
const RESET: Partial<Record<RouteName, () => void>> = { notes: notesScreen.reset, practice: practiceScreen.reset, explore: exploreScreen.reset, actions: actionsScreen.reset, insights: insightsScreen.reset, bring: bringScreen.reset, setup: setupScreen.reset, map: mapScreen.reset, library: doublesScreen.reset, letters: lettersScreen.reset, following: followingScreen.reset, books: booksScreen.reset };
const NotesLoading = (
  <main className="wrap page" aria-busy="true">
    <h1>Notes</h1>
    <div className="empty">Opening your notes…</div>
  </main>
);

const TITLES: Partial<Record<RouteName, string>> = {
  home: "Home", library: "Library", item: "Details", add: "Add", notes: "Notes", settings: "Settings", capture: "Capture", recovery: "Recovery", practice: "Practice", explore: "Explore", actions: "Actions", insights: "Insights", bring: "From another reader", setup: "Set up", map: "Your ideas", letters: "Letters", following: "Following", books: "Free books", "not-found": "Not found",
};

export function App() {
  const route = useRoute();
  const settings = useLoadedSettings();
  // The reader is shown full screen, with its own look and chrome.
  const reading = route.name === "read" && !!route.id;


  // The app's own colours; the reader applies its own look (applyAppearance also follows Auto and sets
  // the browser bar colour). Before paint, so leaving the reader never shows a frame in its colours.
  // The copy for first paint is kept up to date either way.
  useLayoutEffect(() => {
    if (!settings) return; // until they load, the first-paint script's colours stay
    try { mirrorAppearance(settings); } catch { /* first-paint copy only */ }
    if (reading) return;
    try { applyAppearance(settings, "app"); } catch { /* keep the colours from first paint */ }
  }, [settings, reading]);

  // A new screen starts at its top. (The reader finds its own place; the library and Explore go back to where they were left.)
  const tab = route.name === "item" ? route.params.get("tab") : "";
  useLayoutEffect(() => {
    if (route.name !== "library" && route.name !== "read" && route.name !== "explore") document.documentElement.scrollTop = 0;
  }, [route.name, route.id, tab]);

  useEffect(() => {
    document.title = TITLES[route.name] ? `${TITLES[route.name]} · Paperdesk` : "Paperdesk";
  }, [route.name]);

  // "[[" in a highlight's note offers things to link to. It comes after the first page, which doesn't need it.
  useEffect(() => {
    let off: (() => void) | undefined, gone = false;
    void import("./ui/map/linkMenu").then((m) => { if (!gone) off = m.watchLinkFields(); }, () => { /* offline without it: links can be typed */ });
    return () => { gone = true; off?.(); };
  }, []);

  useEffect(() => {
    if (route.name === "login") navigate(hrefFor.library(), { replace: true });
  }, [route.name]);

  let body: ReactNode;
  if (reading) {
    body = (
      <WorkspaceBoundary key={"read/" + route.id} onReset={readerScreen.reset}>
        <ReadRoute docId={route.id!} />
      </WorkspaceBoundary>
    );
  } else {
    let screen: ReactNode;
    switch (route.name) {
      case "home": screen = <Home />; break;
      case "library": screen = route.params.has("doubles") ? <DoublesRoute /> : <Library route={route} />; break;
      case "item": screen = <Details key={route.id} route={route} />; break;
      case "add": screen = <Add key={route.params.toString()} route={route} />; break;
      case "settings": screen = <Settings route={route} />; break;
      case "notes": screen = <NotesRoute route={route} />; break;
      case "capture": screen = <Capture route={route} />; break;
      case "login": screen = <Library route={route} />; break;
      case "recovery": screen = <Recovery />; break;
      case "practice": screen = <PracticeRoute route={route} />; break;
      case "explore": screen = <ExploreRoute route={route} />; break;
      case "actions": screen = <ActionsRoute />; break;
      case "insights": screen = <InsightsRoute route={route} />; break;
      case "bring": screen = <BringRoute />; break;
      case "setup": screen = <SetupRoute />; break;
      case "letters": screen = <LettersRoute />; break;
      case "map": screen = <MapRoute route={route} />; break;
      case "following": screen = <FollowingRoute />; break;
      case "books": screen = <BooksRoute />; break;
      case "continue": screen = <Continue />; break;
      default: screen = <NotFound />;
    }
    body = (
      <Shell route={route}>
        {/* Each screen has its own boundary, so a failing screen leaves the navigation usable. */}
        <WorkspaceBoundary key={route.name} onReset={RESET[route.name]}>{screen}</WorkspaceBoundary>
      </Shell>
    );
  }

  // Everything but the reader sits in .ui, which scopes the app's CSS (the reader shares some class names).
  return (
    <>
      {reading ? body : <div className="ui">{body}</div>}
      <div className="ui">
        <QuickKey reading={reading} />
        <FileDrop />
        <UpdateToast quiet={reading} />
        {/* The reader makes its own offer of a reminder (reader/actions). */}
        {!reading && <Reminding quiet={route.name === "home" || route.name === "actions"} />}
        <Toaster />
      </div>
    </>
  );
}
