// A small book for the tests of the Ask tab: ordinary filler with one telling fact in each of fifteen places, and the
// questions a reader might ask about them.
const FILLER = [
  "The days went by much as before, and nobody at the table had anything new to say about it.",
  "She walked down to the harbour and back, thinking about the weather and the price of bread.",
  "In the evening the family sat together while the fire burned low and the clock went on ticking.",
  "He wrote a few lines in the margin, crossed them out again and went to look out of the window.",
  "Somebody mentioned the road, somebody else the harvest, and after that they all went quiet.",
];
export const FACTS: [fact: string, question: string][] = [
  ["The lighthouse lamp was turned out on purpose by the keeper’s brother Anders.", "Who turned out the lamp?"],
  ["The letter from the mainland said the station would close in April.", "When will the station close?"],
  ["Mara kept a brass key hidden inside the barometer.", "Where is the key hidden?"],
  ["The boy Finn had run away from an orphanage in Bergen.", "Where did Finn run away from?"],
  ["Old Tomas once lost his fishing boat in a storm off the northern reef.", "How did Tomas lose his boat?"],
  ["The log book has seven pages torn out from the winter of the wreck.", "How many pages are torn from the log book?"],
  ["A green flare on the water was the smugglers’ signal.", "What did the green flare mean?"],
  ["The inspector arrived on a Thursday carrying a leather case of accounts.", "What was the inspector carrying?"],
  ["Mara’s daughter Liv studies engineering in the capital.", "What does Liv study?"],
  ["The oil for the lamp had been watered down for months.", "What was wrong with the oil?"],
  ["The ship that sank was called the Margarethe.", "What was the name of the ship that sank?"],
  ["Anders owed a great deal of money to a merchant named Koll.", "Who did Anders owe money to?"],
  ["The cellar floods whenever the spring tide meets a north wind.", "Why does the cellar flood?"],
  ["Finn taught himself to read from the old almanac.", "How did Finn learn to read?"],
  ["At the end the village votes to buy the lighthouse themselves.", "What does the village decide about the lighthouse?"],
];
export const TITLES = ["The letter", "The log book", "Finn", "A light on the water", "What Tomas knew", "The turning"];

const para = (i: number) => Array.from({ length: 4 }, (_, k) => FILLER[(i * 3 + k) % FILLER.length]).join(" ");
/** The book as HTML: about 130,000 letters, too long to be sent whole. */
export const BOOK = TITLES.map((title, c) => `<h2>${title}</h2>\n` + Array.from({ length: 60 }, (_, i) => {
  const at = c * 60 + i, fact = at % 23 === 11 ? FACTS[Math.floor(at / 23)]?.[0] : undefined;
  return `<p>${fact ? `${para(at)} ${fact}` : para(at)}</p>`;
}).join("\n")).join("\n");
