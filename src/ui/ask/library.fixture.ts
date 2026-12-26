// A made-up library of 40 short items on known themes, for tests of finding passages.
import { saveDoc, type NewDoc } from "../../lib/repo";

export const newDoc = (title: string, parts: string[], more: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title, author: "", siteName: "", url: "", sourceKey: "t:" + title, text: parts.join("\n\n"), html: parts.map((p) => `<p>${p}</p>`).join(""),
  words: 200, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...more,
});

export const THEMES: [title: string, ...parts: string[]][] = [
  ["Putting it off", "Procrastination is putting off a task although we know it will cost us. It is mostly about the feeling the task brings, not about laziness."],
  ["The evening brain", "Sleep sorts the day. During deep sleep the memory of what was learned is replayed and strengthened."],
  ["Coffee at noon", "Caffeine blocks the signal that makes us feel tired. A cup late in the day can still be at work at midnight."],
  ["Walking and thinking", "A walk among trees rests attention. After walking outdoors people concentrate better."],
  ["How forgetting works", "Forgetting is quick at first and then slows. Reviewing just before something fades keeps it for longer."],
  ["The Roman roads", "Roman roads were laid in layers of stone and gravel, so that rain ran off and legions could march."],
  ["Bread at home", "Sourdough rises because wild yeast and bacteria feed on the flour and give off gas."],
  ["Octopus minds", "An octopus has most of its neurons in its arms, and each arm can act on its own."],
  ["The phone in the room", "A smartphone on the desk takes a share of attention even when it is silent and face down."],
  ["Small habits", "A habit forms when the same cue leads to the same action again and again. Start so small that it cannot fail."],
  ["Money that grows", "Compound interest means that interest earns interest, so early savings matter far more than late ones."],
  ["The warming seas", "Warmer seas make coral expel the algae it lives on, and the reef turns white."],
  ["Vaccines explained", "A vaccine shows the immune system a harmless piece of a germ so that it remembers it."],
  ["On boredom", "Boredom is the wish to do something while finding nothing worth doing. It can start new ideas."],
  ["Stress before exams", "A little stress sharpens focus, but too much stress empties working memory."],
  ["Bees and flowers", "Honeybees tell each other where the flowers are with a waggle dance."],
  ["The printing press", "Gutenberg's movable type made books cheap, and reading spread far beyond monasteries."],
  ["Black holes", "A black hole is so dense that not even light can leave it."],
  ["Learning a language", "Speaking a new language a little every day beats long lessons once a week."],
  ["The salt trade", "Salt was once so valuable that roads and towns grew up to carry and tax it."],
  ["Meditation basics", "In meditation one notices that the mind has wandered and brings it back to the breath, without scolding."],
  ["Why we procrastinate less with deadlines", "Near deadlines cut delay: a task due tomorrow is started, one due next month waits."],
  ["Night shifts", "Working at night fights the body clock, and daytime sleep is shorter and lighter."],
  ["The water cycle", "Water evaporates, forms clouds, falls as rain and runs back to the sea."],
  ["Chess openings", "Good chess openings bring pieces out, guard the king and fight for the centre."],
  ["Gardening in shade", "Ferns and hostas thrive in shade where roses would sulk."],
  ["The heart pump", "The heart pushes blood round the body through arteries and draws it back through veins."],
  ["Reading aloud", "Children who are read to meet far more words than they hear in talk."],
  ["Volcanoes", "Magma rises where plates pull apart or one dives under another, and volcanoes follow."],
  ["Paper making", "Paper is a mat of plant fibres, lifted from water on a screen and pressed dry."],
  ["Marathon training", "Long slow runs build endurance; rest days let muscles repair and grow."],
  ["The stars at sea", "Sailors once found their latitude by the height of the pole star."],
  ["Decision fatigue", "After many choices in a row people pick the easiest option or put the choice off."],
  ["Wolves in the park", "When wolves returned, elk stopped lingering by rivers and the willows grew back."],
  ["Tea", "Green, black and oolong tea come from one plant; what differs is how long the leaves are left to brown."],
  ["Electric cars", "An electric car stores energy in a battery and gets some of it back when braking."],
  ["Jazz", "In jazz the players improvise over a shared set of chords."],
  ["पढ़ने की आदत", "पढ़ना एक आदत है। रोज़ थोड़ा पढ़ने से ध्यान बढ़ता है।"],
  ["The library of Alexandria", "Scholars at Alexandria tried to gather a copy of every book in the world."],
  ["Glass", "Glass is made by melting sand and cooling it too fast for crystals to form."],
];

export async function fill(): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const [title, ...parts] of THEMES) ids.set(title, (await saveDoc(newDoc(title, parts))).id);
  return ids;
}
