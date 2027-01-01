// The words of the guide: for each place people read, the ways to bring something over, the likeliest first.
// Button names are those of the apps and help pages in late 2026.
import type { Source } from "../../lib/bring/types";

export type From = "kindle" | "kobo" | "play" | "apple" | "readwise" | "shop" | "other";
export type What = "highlights" | "book";

export interface Way {
  title: string;
  steps: string[];
  /** What isn't certain, or what to expect. */
  note?: string;
}

export interface Guide {
  name: string;
  /** Said under the name, where the choice alone wouldn't tell. */
  about?: string;
  /** The reader whose text files and databases these ways end in. */
  source?: Source;
  /** Only one kind of thing can come from here, so it isn't asked. */
  only?: What;
  ways: Partial<Record<What, Way[]>>;
}

const way = (title: string, steps: string[], note?: string): Way => ({ title, steps, note });

export const GUIDES: Record<From, Guide> = {
  kindle: {
    name: "Kindle", source: "kindle",
    ways: {
      highlights: [
        way("With a Kindle e-reader and its cable", [
          "Connect the Kindle to a computer.",
          "Open the Kindle drive, then the folder “documents”.",
          "Choose the file “My Clippings.txt” below. It holds every book at once.",
        ], "Newer Kindles may not have this file. On a Mac, a newer Kindle also needs Amazon’s “USB File Manager”."),
        way("With the Kindle app, one book at a time", [
          "Open the book, tap the page and open your notebook.",
          "Tap Share, then “Export Notebook”.",
          "For citation style choose “None”, then “Export”.",
          "Save the file, or send it to yourself, and choose it below.",
        ]),
        way("By e-mail from the Kindle itself", [
          "On the Kindle, open the book and tap the three dots.",
          "Choose “Notes & Highlights”, then “Export Notes”.",
          "Amazon e-mails you a CSV file. Save it and choose it below.",
        ], "For books bought from Amazon, with Wi-Fi and Sync turned on."),
      ],
      book: [
        way("A bought book without copy protection", [
          "On Amazon, open “Manage Your Content and Devices”.",
          "Find the book and download it as EPUB or PDF.",
          "Choose that file below.",
        ], "Amazon offers this only when the author chose no copy protection. Other bought books open only in Kindle."),
        way("A file you put on the Kindle yourself", [
          "Connect the Kindle to a computer with its cable.",
          "Copy the file out of the folder “documents”.",
          "Choose it below.",
        ], "If you still have the file you sent to the Kindle, use that one."),
      ],
    },
  },
  kobo: {
    name: "Kobo", source: "kobo",
    ways: {
      highlights: [
        way("With the reader, its cable and a computer", [
          "Connect the Kobo and tap “Connect” on its screen.",
          "Below, choose the drive “KOBOeReader” or the file “KoboReader.sqlite” in its hidden folder “.kobo”.",
          "Every book comes over at once.",
        ], "To see hidden folders: on a Mac press Shift, Command and full stop; on Windows turn on “Hidden items” under View."),
        way("From kobo.com, for books bought there", [
          "On kobo.com open My Account, then “My Books”.",
          "Next to the book, choose “Export Annotations” and the file format “.txt”.",
          "Choose “Generate File”, download it, and choose it below.",
        ], "Only some authors allow this. We haven’t been able to try such a file, so please check what comes over."),
        way("A text file from the reader, for any book", [
          "Connect the Kobo. In “.kobo/Kobo”, open “Kobo eReader.conf” in a text editor.",
          "Under [FeatureSettings] add the line ExportHighlights=true, save and eject.",
          "On the Kobo, hold the book’s cover and choose “Export Annotations”.",
          "Connect again and choose the file in “Exported Annotations” below.",
        ], "A hidden setting that Kobo doesn’t promise to keep. Books you added yourself also leave “.annot” files in “Digital Editions”; those work too."),
      ],
      book: [
        way("A file you put on the Kobo yourself", [
          "Connect the Kobo to a computer and tap “Connect”.",
          "Copy the book off the drive “KOBOeReader”.",
          "Choose it below.",
        ]),
        way("A book bought from Kobo", [
          "On kobo.com open My Account, then “My Books”.",
          "Next to the book, choose “Download”.",
          "If you get an EPUB or PDF, choose it below.",
        ], "Copy-protected books arrive as a file for Adobe Digital Editions, which Paperdesk can’t open."),
      ],
    },
  },
  play: {
    name: "Google Play Books", source: "play-books",
    ways: {
      highlights: [
        way("The notes document in your Google Drive", [
          "In Play Books, open “Play Books Settings” and turn on “Save notes, highlights, and bookmarks”.",
          "Open the book and add one highlight, so that the document is written.",
          "In Google Drive, open the folder “Play Books Notes” and download the book’s document as Word (.docx).",
          "Choose it below. Several at once are fine.",
        ], "Some publishers let only part of your highlighted words into the document. Your typed notes always come."),
        way("Google Takeout, everything at once", [
          "Go to takeout.google.com and tick only “Google Play Books”.",
          "Create the export and download the zip file.",
          "Choose the zip below.",
        ], "Takeout cuts highlighted words short. The Drive documents have them whole."),
      ],
      book: [
        way("Download from your library", [
          "On play.google.com/books open “My books”.",
          "Choose the three dots on the book, then “Download EPUB” or “Download PDF”.",
          "Choose that file below.",
        ], "A file ending in .acsm means the book is copy-protected, and Paperdesk can’t open it."),
        way("Books you uploaded yourself", [
          "Go to takeout.google.com and tick only “Google Play Books”.",
          "Download the zip and choose it below. Books of your own are inside.",
        ]),
      ],
    },
  },
  apple: {
    name: "Apple Books", source: "apple-books",
    ways: {
      highlights: [
        way("On an iPhone or iPad", [
          "Open the book, tap the page, then Menu, “Contents” and “Highlights”.",
          "Tap the checklist button and choose your highlights.",
          "Tap Share, then Mail, and send them to yourself.",
          "Open the mail, select all, copy, and paste below.",
        ], "Apple Books has no export button. Sharing is the way it allows."),
        way("On a Mac, from the app’s own files", [
          "Close Books. In Finder press Shift, Command and G.",
          "Go to ~/Library/Containers/com.apple.iBooksX/Data/Documents",
          "Copy the folders “AEAnnotation” and “BKLibrary” to your Desktop.",
          "Drop both folders below. Every book comes over at once.",
        ], "For people at ease with files. It reads the files and changes nothing."),
      ],
      book: [
        way("A file you added yourself", [
          "Find the EPUB or PDF in Files or in Finder.",
          "Choose it below.",
        ], "Books bought from Apple open only in Apple Books."),
      ],
    },
  },
  readwise: {
    name: "Readwise", source: "readwise", only: "highlights",
    ways: {
      highlights: [way("Your Readwise table", [
        "Sign in and open readwise.io/export.",
        "At the bottom of the page choose “CSV”.",
        "Choose the file “readwise-data.csv” below.",
      ])],
    },
  },
  shop: {
    name: "A shop without copy protection", about: "Leanpub, Smashwords, Humble Bundle, publishers", only: "book",
    ways: {
      book: [
        way("Leanpub", ["Choose your picture at the top right, then “Library”.", "Choose the book.", "Under “Read this book”, download the EPUB and choose it below."]),
        way("Smashwords", ["Sign in and open your “Library”.", "Download the book as EPUB.", "Choose that file below."]),
        way("Humble Bundle, a publisher or an author", ["Open your download page, or the link in your order e-mail.", "Download the EPUB (or the PDF).", "Choose that file below."]),
      ],
    },
  },
  other: {
    name: "Another app", about: "Hypothesis, Zotero and more", only: "highlights",
    ways: {
      highlights: [
        way("Hypothesis", ["Open the page you highlighted, with Hypothesis on.", "Choose Share, then “Export”, and the format JSON.", "Choose that file below."]),
        way("Zotero", ["Right-click the item and choose “Add Note from Annotations”.", "Right-click the note, choose “Export Note…” and Note HTML.", "Choose that file below."]),
        way("Anything else", ["Drop what the app gave you below. Paperdesk looks inside and says what it found.", "Or copy your highlights and paste them."], "Lists of saved links and bookmarks are not highlights, and are brought in separately."),
      ],
    },
  },
};

export const FROMS = Object.keys(GUIDES) as From[];
