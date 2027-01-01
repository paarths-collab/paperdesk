// The ready catalogues, each with one honest line, and the good first books.

export interface Source {
  id: string;
  name: string;
  about: string;
  url: string;
  /** Where to search, when it is known without asking. "" = the catalogue's own answer says. */
  search: string;
  /** Searched by the one search field. */
  searchable: boolean;
  /** Extra values for the search address. */
  extra?: Record<string, string>;
  /** Signs in with a member's e-mail address and an empty password. */
  member?: boolean;
  /** Other addresses its covers come from. */
  covers?: string;
}

export const SOURCES: Source[] = [
  { id: "gutenberg", name: "Project Gutenberg", about: "Over 75,000 books whose copyright has ended in the United States.", url: "https://www.gutenberg.org/ebooks.opds/", search: "https://www.gutenberg.org/ebooks/search.opds/?query={searchTerms}", searchable: true },
  { id: "standard", name: "Standard Ebooks", about: "Carefully made editions. Everyone sees the newest; the whole catalogue is for their members.", url: "https://standardebooks.org/feeds/atom/new-releases", search: "", searchable: false },
  { id: "openlibrary", name: "Open Library", about: "From the Internet Archive. Paperdesk asks only for books that are free to read.", url: "https://openlibrary.org/opds/?mode=open_access", search: "https://openlibrary.org/opds/search{?query,mode,limit}", searchable: true, extra: { mode: "open_access", limit: "20" }, covers: "https://covers.openlibrary.org" },
  { id: "archive", name: "Internet Archive", about: "Scans of old books, often only as PDF. Check each book’s rights.", url: "https://archive.org/services/opds", search: "https://archive.org/services/opds/catalog{?query}&type=search", searchable: true },
];

export const MEMBER: Source = { id: "standard", name: "Standard Ebooks", about: SOURCES[1].about, url: "https://standardebooks.org/feeds/opds", search: "", searchable: true, member: true };

export const gutenberg = (id: number) => ({ url: `https://www.gutenberg.org/ebooks/${id}.opds`, page: `https://www.gutenberg.org/ebooks/${id}` });

export interface First { id?: number; title: string; author: string; why: string; lang?: string; /** No sure id: these words are searched for. */ search?: string }

/** Short, clear or funny books that are easy to start with. */
export const FIRST_BOOKS: First[] = [
  { id: 11, title: "Alice’s Adventures in Wonderland", author: "Lewis Carroll", why: "Funny, in short chapters" },
  { id: 1661, title: "The Adventures of Sherlock Holmes", author: "Arthur Conan Doyle", why: "One mystery at a sitting" },
  { id: 55, title: "The Wonderful Wizard of Oz", author: "L. Frank Baum", why: "Plain words, quick pace" },
  { id: 844, title: "The Importance of Being Earnest", author: "Oscar Wilde", why: "A very funny play, short lines" },
  { id: 46, title: "A Christmas Carol", author: "Charles Dickens", why: "Short, warm and complete" },
  { id: 35, title: "The Time Machine", author: "H. G. Wells", why: "A short adventure" },
  { id: 43, title: "Dr Jekyll and Mr Hyde", author: "Robert Louis Stevenson", why: "Short and gripping" },
  { id: 215, title: "The Call of the Wild", author: "Jack London", why: "A dog’s story, fast moving" },
  { id: 236, title: "The Jungle Book", author: "Rudyard Kipling", why: "Separate stories" },
  { id: 5200, title: "Metamorphosis", author: "Franz Kafka", why: "Strange, clear and short" },
  { title: "प्रेमचंद की कहानियाँ", author: "Premchand", why: "Short stories in Hindi", lang: "hi", search: "प्रेमचंद" },
  { title: "पंचतंत्र", author: "", why: "Short tales in Hindi", lang: "hi", search: "पंचतंत्र" },
];

export const US_ONLY = "Free in the United States. Elsewhere, check your local law.";
