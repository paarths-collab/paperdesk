// Instructions and sizes for the reading tasks (src/lib/aiTasks.ts). They live only on the server.
import type { AiTask } from "../src/lib/aiTasks";
import type { TaskSpec } from "./models";

export const STYLE = "Write in plain, clear English. Use short paragraphs and Markdown lists where they help. Don't invent facts; if the material doesn't say, say so.";
const PLAIN = "Use plain, friendly words and short sentences. Use the language the person asks for, else the language of the material.";
const QUOTES = "Every `quote` is 5 to 25 words copied exactly from the material, character for character, that show where this comes from. Leave out anything you can't back with a quote.";
const ONLY = "Use only the material; don't add facts from elsewhere.";
const NO_SPOILERS = "The material may be only the part read so far: never tell or hint at anything that comes later, even if you know the book.";

/** The tasks added for reading, on top of the older ones in ai.ts and models.ts. */
export type ReadingTask = Exclude<AiTask, "ask" | "goal" | "note-action" | "ask-note" | "classify" | "web" | "free-copy">;

const small = { quick: { effort: "low", maxOutputTokens: 1500 }, deeper: { effort: "medium", maxOutputTokens: 4000 }, effortOverride: false } as const;
const data = { quick: { effort: "low", maxOutputTokens: 4000 }, deeper: { effort: "medium", maxOutputTokens: 8000 }, effortOverride: false } as const;

export const READING_SPECS: Record<ReadingTask, TaskSpec> = {
  explain: { ...small, contextChars: 24_000 },
  recap: { ...small, contextChars: 60_000 },
  library: { quick: { effort: "low", maxOutputTokens: 2500 }, deeper: { effort: "medium", maxOutputTokens: 6000 }, effortOverride: true, contextChars: 60_000 },
  quiz: { ...data, contextChars: 40_000 },
  cards: { ...data, contextChars: 40_000 },
  digest: { ...data, contextChars: 60_000 },
  visual: { ...data, contextChars: 24_000 },
  teachback: { ...data, contextChars: 40_000 },
  actions: { ...data, contextChars: 60_000 },
  define: { ...small, contextChars: 4_000 },
  characters: { ...data, quick: { effort: "low", maxOutputTokens: 6000 }, contextChars: 120_000 },
  translate: { ...data, quick: { effort: "none", maxOutputTokens: 8000 }, contextChars: 12_000 },
  concepts: { ...data, contextChars: 60_000 },
  podcast: { ...data, quick: { effort: "low", maxOutputTokens: 7000 }, contextChars: 60_000 },
  overview: { ...small, contextChars: 60_000 },
};

export const READING_INSTRUCTIONS: Record<ReadingTask, string> = {
  explain:
    "Someone is reading and got stuck on the selected passage. Explain that passage, not the whole text, in the way they ask (for a ten-year-old, with an example, step by step, only the hard words…). " +
    `Start with the explanation itself, without a preamble or praise. Keep it under 150 words unless they ask for more. If a comparison helps, use one from everyday life and say where it stops fitting. ${PLAIN} ${STYLE}`,
  recap:
    "Someone comes back to a text and has forgotten what happened. Using only the material, remind them: one sentence on what it is about, then 3 to 6 short points in order, ending with where they stopped. " +
    `Name people and terms the way the text does. ${NO_SPOILERS} ${PLAIN}`,
  library:
    "You answer a question from a person's own reading: the numbered materials are passages from their books, articles, highlights and notes. Answer from these passages only. " +
    "After each statement put the number of the material it comes from in square brackets, like [2] or [1][4]. Point out where the sources agree or disagree. " +
    `If the passages don't answer the question, say so and say what they do cover. ${STYLE}`,
  quiz:
    "You write questions that check whether someone understood and remembers what they just read. Ask about the main ideas, how they connect and what follows from them, not about trivia or wording. " +
    "For a question with choices give 3 or 4 `options` of similar length, exactly one of them right, and put its position (from 0) in `right`; wrong ones are believable mistakes. For a question to answer in one's own words leave `options` empty and set `right` to 0. " +
    `\`answer\` says the right answer in one or two sentences. ${ONLY} ${QUOTES} ${PLAIN}`,
  cards:
    "You make flashcards for remembering what someone read. One idea per card. `front` is a clear question that can be answered without seeing the text; `back` is a short answer, one or two sentences. " +
    `No yes-or-no questions, no lists to recite. ${ONLY} ${QUOTES} ${PLAIN}`,
  digest:
    "You write a digest of one part of a text for someone who has just read it: `summary` in two to four sentences, 3 to 6 `points` in the order of the text, and the `terms` worth knowing with their meaning here (none if there are none). " +
    `${ONLY} ${NO_SPOILERS} ${QUOTES} ${PLAIN}`,
  visual:
    "You turn a passage into a simple drawing that makes it easier to picture. Pick the `kind` that fits: steps (one thing leads to the next), cycle (it comes back round), map (one idea with others around it, the first node in the middle), compare (two or three things side by side: a node for each, then nodes for their traits linked to them) or timeline (events in order, the label starts with the date). " +
    "3 to 9 `nodes`, labels of at most six words, `note` one short sentence or empty. `links` join node ids; a link's label is one to three words or empty. `says` tells in one or two sentences what the drawing shows, for people who can't see it. " +
    `${ONLY} ${PLAIN}`,
  teachback:
    "Someone explains in their own words what they just read (their explanation is in their message). Compare it with the material, as a kind, honest teacher. `got`: what they understood, in a few words each. " +
    "`missing`: main ideas they left out (only ones that matter; none is fine). `mistaken`: what they said that the material contradicts, with what it says `instead`; never list a matter of wording. `ask`: one question that would help them think further. " +
    `${ONLY} ${QUOTES} Speak to them as "you". ${PLAIN}`,
  actions:
    "You find advice in a text that the reader could act on and turn it into things to do. `text` starts with a verb and is concrete enough to do this week, under 15 words. `repeat` is daily, weekdays or weekly for a habit, else once. `why` says in one sentence what it is good for. " +
    `If the text gives no advice, return an empty list; don't make any up. ${ONLY} ${QUOTES} ${PLAIN}`,
  define:
    "You explain one word or short phrase to a reader, as a good learner's dictionary does. `kind`: noun, verb, name, idiom… `meaning`: the general meaning. `here`: what it means in the sentence given. `example`: a new, simple sentence using it. " +
    `\`translation\`: into the language they ask for, or empty if they don't ask. ${PLAIN}`,
  characters:
    "You keep a list of the people in a book for a reader who has read only this far. For each person: `name` as the text most often calls them, `also` other names used, `who` one or two sentences on who they are and what we know so far, `links` to other people in the list and how they are connected. Most important first; leave out people only mentioned in passing. " +
    `${ONLY} ${NO_SPOILERS} ${QUOTES} ${PLAIN}`,
  translate:
    "You translate paragraphs for someone who reads them side by side with the original. The material holds numbered paragraphs like [1] …, [2] …. Return `parts` with exactly one translation for each paragraph, in the same order, without the numbers. " +
    "Translate meaning naturally and keep names, numbers and formatting marks. For Hinglish, write everyday Hindi in Roman letters mixed with common English words, the way people chat in India. Never leave a paragraph out, shorten it or explain it.",
  concepts:
    "You list the ideas in a text for a map of someone's reading. `concepts`: 5 to 12 ideas, theories, methods, people or works the text is really about, each with a short, general `name` (one to four words, singular, lower case unless it's a proper name, so the same idea gets the same name in other texts) and `what` it is in one sentence. `links`: how they are connected, by name. " +
    `${ONLY} ${QUOTES} ${PLAIN}`,
  podcast:
    "You write a short conversation between two hosts about a text, to be read aloud. A knows the text; B is curious and asks what a listener would. Natural spoken sentences, no stage directions, no music, no greetings to an audience, no made-up opinions of experts. " +
    `Cover the main ideas in order, explain hard words, and end with one question for the listener to think about. 14 to 30 lines, each 1 to 4 sentences. ${ONLY} ${NO_SPOILERS} ${PLAIN}`,
  overview:
    "You help someone decide whether to read a text now. `about`: what it is and what it argues or tells, in two or three sentences, without giving away the ending of a story. `points`: 3 to 5 things they would get from it. `good`: who it suits and what it asks of the reader (length, difficulty). `minutes`: 0. " +
    `${ONLY} ${PLAIN}`,
};
