// What the search is asked and what it answers. Everything here can be sent to and from a worker.
import type { Doc } from "../types";
import type { Piece } from "./snippet";

/** Items by their title, author and labels; passages inside them; and what the person made from them. */
export const KINDS = ["items", "inside", "highlights", "notes", "cards"] as const;
export type Kind = (typeof KINDS)[number];

/** Look only at one item, a folder (with the folders in it), a genre, tag or author, or at highlights of one colour. */
export interface Scope { item?: string; folder?: string; genre?: string; tag?: string; author?: string; meaning?: string }

export interface Question {
  q: string;
  scope: Scope;
  /** How many of each kind to show. Everything is counted. In a search inside one item: how many passages. */
  limits: Record<Kind, number>;
  /** The ids of what is on the screen already: it stays where it is, as long as it is still found. */
  keep?: Partial<Record<Kind, string[]>>;
}

/** An item without its html and text. */
export interface ItemHit { id: string; doc: Doc; title: Piece[]; author: Piece[]; /** The genre, tag or site that was meant, when title and author don't say why it's here. */ label: Piece[] }
export interface PlaceHit {
  /** Where it is on the page, and its first words, for the link. */
  at: number; words: string;
  section: Piece[]; text: Piece[];
  /** 3 = the words as they were typed, 2 = close to each other, 1 = only some of them. */
  rank: 1 | 2 | 3;
}
export interface InsideHit { id: string; doc: Doc; title: Piece[]; places: PlaceHit[]; total: number }
export interface HighlightHit { id: string; docId: string; title: string; lang?: string; color: string; text: Piece[]; note: Piece[]; label: Piece[] }
export interface NoteHit { id: string; title: Piece[]; text: Piece[]; label: Piece[]; /** The item it is the notepad of. */ about: string; aboutLang?: string; /** Of the note’s own words. */ lang?: string; updatedAt: number }
export interface CardHit { id: string; type: "card" | "task"; front: Piece[]; back: Piece[]; docId: string; highlightId: string; about: string; /** Of the item it comes from. */ aboutLang?: string; /** Of its own words. */ lang?: string; done: boolean }

export interface FolderHit { id: string; name: Piece[]; path: string; n: number }

export interface Pile<T> { hits: T[]; total: number }
export interface Found {
  /** Folders with this name, when the search isn't about a part of the library already. */
  folders: FolderHit[];
  items: Pile<ItemHit>; inside: Pile<InsideHit>; highlights: Pile<HighlightHit>; notes: Pile<NoteHit>; cards: Pile<CardHit>;
  /** Highlights found of each colour, whatever colour is chosen. */
  colors: Record<string, number>;
  /** The name of the item or folder that is looked in ("" when it isn't there any more). */
  within: string;
  /** Texts looked through so far, of how many. */
  looked: number; of: number;
  done: boolean;
}

/** One way to look around: a genre, tag or author with the number of items. */
export interface Shelfmark { name: string; n: number }
export interface Overview { items: number; reading: Doc[]; genres: Shelfmark[]; tags: Shelfmark[]; authors: Shelfmark[] }

/** Names to jump to. */
export interface Names {
  items: Pick<Doc, "id" | "title" | "author" | "kind" | "openedAt">[];
  notes: { id: string; title: string; /** The item it is the notepad of. */ about: string }[];
  folders: { id: string; name: string; path: string }[];
}

/** Another search that does find something. */
export interface Hint { why: "spelling" | "fewer" | "quotes" | "everywhere"; q: string }
