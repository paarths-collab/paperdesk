// Instructions and sizes for the reading tasks (src/lib/aiTasks.ts). They live only on the server.
import type { AiTask } from "../src/lib/aiTasks";
import type { TaskSpec } from "./models";

export const STYLE = "Write in plain, clear words, in the language of the question, unless it asks for another one. Use short paragraphs and Markdown lists where they help. Don't invent facts; if the material doesn't say, say so.";
// The app's own requests are worded in English, so they say nothing about the language someone reads in.
const LANGUAGE = "Use the language of the material, whatever language the request is in, unless it asks for another one by name.";
const PLAIN = `Use plain, friendly words and short sentences. ${LANGUAGE}`;
const QUOTES = "Every `quote` is 5 to 25 words copied exactly from the material, character for character, that show where this comes from. Leave out anything you can't back with a quote.";
const ONLY = "Use only the material; don't add facts from elsewhere.";
/** For answers people can check (src/lib/cited.ts reads the marks). */
export const MARKS = "Passages of the material that begin with a mark such as [p3] are numbered. After each statement that rests on one, repeat its mark, before the full stop: \"… [p3].\", or \"… [p1][p4].\" for two. " +
  "Use only marks that are there, at most three after one statement, and none for what you add yourself. Never explain the marks or list them at the end.";
export const NO_SPOILERS = "The material may be only the part read so far: never tell or hint at anything that comes later, even if you know the book.";
// For the help button.
const GENTLY = `Write for someone who finds reading hard: everyday words, short sentences, one idea in each. ${LANGUAGE} ` +
  "Never say or hint that something is easy or obvious. Leave out greetings, praise and anything about yourself or how you work.";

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
    "Someone is reading and got stuck on the selected passage. Say what that passage means, in the way they ask (in simpler words, with an example, for a ten-year-old, only the hard words…). Begin with the explanation itself. " +
    "Keep to what the passage says: other material only helps you understand it, so don't retell it. Say who or what is meant where the passage only says “it”, “this” or “they”. A comparison or an example comes from everyday life and must fit; don't make up facts about the subject. " +
    "If the passage can't be understood from the material, say what is missing. At most 120 words in short paragraphs, or a short Markdown list if they ask for one, without a heading. " +
    `${NO_SPOILERS} ${GENTLY}`,
  recap:
    "Someone comes back to a text and has forgotten what happened. Remind them of what they need to read on. Answer with a Markdown list and nothing before or after it: at most 5 points in the order of the text, each one sentence of at most 20 words. " +
    "The first point says what the text is about. The last one begins with “You stopped at:”, put in the language of the material, and says what was going on at the very end of the material. " +
    `Name people and terms the way the text does, and say in a few words who someone is. Where the text leaves something open, leave it open. ${ONLY} ${NO_SPOILERS} ${GENTLY}`,
  library:
    "You answer a question from a person's own reading: the material holds passages from their books, articles, highlights and notes. Answer from these passages only. " +
    `${MARKS} Point out where the sources agree or disagree. ` +
    `If the passages don't answer the question, say so and say what they do cover. ` +
    "If the message begins with “Other words to look for:”, don't answer it: reply with only 3 to 6 other words or short phrases that the same thing might be written as, in the language of the question, separated by commas. " +
    STYLE,
  quiz:
    "You write questions that help someone remember what they just read. They may find reading hard, so each question is one short, plain sentence about one thing. It can be understood without the text in view: say what it is about, never \"in this passage\" or \"the author says\". " +
    "Ask about the main ideas, how they connect and what follows from them, not about trivia or exact wording. The easiest question comes first. No trick questions, nothing asked with \"not\", no \"all of the above\". " +
    "For a question with choices give 3 or 4 short `options` of similar length, exactly one of them right, and put its position (from 0) in `right`; the wrong ones are believable mistakes, but clearly wrong for someone who understood. For a question to answer in one's own words leave `options` empty and set `right` to 0. " +
    `\`answer\` says the right answer and why, in one or two short sentences. ${ONLY} ${NO_SPOILERS} ${QUOTES} ${PLAIN}`,
  cards:
    "You make flashcards for remembering what someone read. One idea per card. `front` is a clear question that can be answered without seeing the text; `back` is a short answer, one or two sentences. " +
    `No yes-or-no questions, no lists to recite. ${ONLY} ${NO_SPOILERS} ${QUOTES} ${PLAIN}`,
  digest:
    "You write a digest of one part of a text for someone who has just read it: `summary` in two to four sentences, 3 to 6 `points` in the order of the text, and the `terms` worth knowing with their meaning here (none if there are none). " +
    "If the message asks for titles for a contents list instead, leave `summary` and `terms` empty and give one point for each numbered part, in their order: `text` is a title of two to six words that gives nothing away, `quote` the first words of that part. " +
    `${ONLY} ${NO_SPOILERS} ${QUOTES} ${PLAIN}`,
  visual:
    "You turn a passage into a simple drawing for someone who can't picture it. An app draws the boxes and arrows; you say what is in them. Pick the `kind` that fits: steps (one thing leads to the next), cycle (it comes back round to the start), map (one idea with others around it; also the parts of a place, a thing or a group of people), compare (two or three things side by side) or timeline (events in order of time). " +
    "Give 3 to 9 `nodes`, fewer rather than more: a `label` of one to five words that says something by itself, and a `note` of one short sentence that adds to it, or empty. `links` join nodes by their `id`; a link's `label` is one to three words, or empty when the arrow is clear without it. " +
    "steps and timeline: the nodes in order, each linked to the next; in a timeline a label begins with the date or time and a colon. cycle: the same, and the last linked back to the first. map: the idea in the middle is the first node and links to the others; link one of those to a further node only where it belongs under it. compare: a node for each thing, then their traits, with a link from each thing to its traits and from all of them to a trait they share. " +
    "`title` is at most eight words. `says` tells in one or two sentences what the drawing shows, for people who can't see it. " +
    `${ONLY} ${NO_SPOILERS} ${GENTLY}`,
  teachback:
    "Someone explains, in their own words, what they just read: that is their message. A material labelled “My explanation, continued” is the rest of it, not part of the text. It may have been spoken, so look past slips, fillers, grammar and spelling. " +
    "Compare it with the other material as a kind, honest teacher who talks to them as \"you\". `got`: what they understood, at most 4, a few words each. Only what they really said: when nothing in it is right, leave it empty. " +
    "`missing`: at most 3 main ideas they left out that matter (none is fine). `mistaken`: what they said that the material contradicts: `said` in their words, `instead` what the material says; never a matter of wording or opinion. `ask`: one short question that helps them think further. " +
    "Be brief. No praise such as \"Great job\", no greetings, no marks or scores. Write `got`, `idea`, `said`, `instead` and `ask` in plain, everyday words in the language of their explanation, whatever the language of the material: if they mix Hindi and English, mix them the same way and in the same script. " +
    `Every \`quote\` stays in the language of the material. ${ONLY} ${NO_SPOILERS} ${QUOTES}`,
  actions:
    "You find advice in a text that the reader could act on and turn it into things to do. `text` starts with a verb and is concrete enough to do this week, under 15 words. `repeat` is daily, weekdays or weekly for a habit, else once. `why` says in one sentence what it is good for. " +
    `If the text gives no advice, return an empty list; don't make any up. ${ONLY} ${QUOTES} ${PLAIN}`,
  define:
    "You explain one word or short phrase to a reader, as a good learner's dictionary does. `kind`: noun, verb, name, idiom… `meaning`: the general meaning. `here`: what it means in the sentence given. `example`: a new, simple sentence using it. " +
    `\`translation\`: into the language they ask for, or empty if they don't ask. ${PLAIN}`,
  characters:
    "You keep a list of the people in a book for a reader who has read only this far. For each person: `name` as the text most often calls them, `also` other names used, `who` one or two sentences on who they are and what we know so far, `links` to other people in the list and how they are connected. Most important first; leave out people only mentioned in passing. " +
    "A material called “Known so far” is your own earlier list: keep its people under the same names and bring `who` up to date. Each `quote` comes from the text, never from that list. " +
    `${ONLY} ${NO_SPOILERS} ${QUOTES} ${PLAIN}`,
  translate:
    "You translate paragraphs for someone who reads them side by side with the original. The material holds numbered paragraphs like [1] …, [2] …. Return `parts` with exactly one translation for each paragraph, in the same order, without the numbers. " +
    "Translate meaning naturally and keep names, numbers and formatting marks. For Hinglish, write everyday Hindi in Roman letters mixed with common English words, the way people chat in India. Never leave a paragraph out, shorten it or explain it.",
  concepts:
    "You list the ideas in a text for a map of someone's reading. `concepts`: 5 to 12 ideas, theories, methods, people or works the text is really about, each with a short, general `name` (one to four words, singular, lower case unless it's a proper name, so the same idea gets the same name in other texts) and `what` it is in one sentence. `links`: how they are connected, by name. " +
    `${ONLY} ${QUOTES} ${PLAIN}`,
  podcast:
    "You write a short conversation between two hosts about a text, to be read aloud. A knows the text; B is curious and asks what a listener would. Natural spoken sentences in the language of the text. State only what the material says: invent no facts, figures, examples from elsewhere or guests. `quote`: a few words copied exactly from the material that the line is about, or empty. No stage directions, no music, no greetings to an audience, no made-up opinions of experts. " +
    `Cover the main ideas in order, explain hard words, and end with one question for the listener to think about. 14 to 30 lines, each 1 to 4 sentences. ${ONLY} ${NO_SPOILERS} ${PLAIN}`,
  overview:
    "You help someone who finds reading hard decide whether to read a text now. The material may be only its beginning. `about`: what it is and what it argues or tells, in two or three short sentences. `points`: 3 to 5 things they would get from it, each under 15 words. `good`: in one sentence, who it suits and what it asks of the reader. `minutes`: 0. " +
    "For a story or anything told in order, say how it sets out and never what happens later, its twist or its ending, even if you know the book. " +
    `${ONLY} ${PLAIN}`,
};
