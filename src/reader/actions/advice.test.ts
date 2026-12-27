import { describe, expect, it } from "vitest";
import { adviceScore, findAdvice } from "./advice";

const paras = (text: string) => { let at = 0; return text.split("\n").map((p) => { const start = at; at += p.length + 1; return { start, end: start + p.length }; }); };
const found = (text: string, most = 10) => findAdvice(text, paras(text), 0, text.length, { most }).map((a) => text.slice(a.start, a.end));

const HELP = [
  "Most of us think willpower is the problem. It rarely is.",
  "Put the phone in another room before you sit down. You should also decide, the night before, what you will read.",
  "Each evening, write down one thing that went well. Never check your messages in bed.",
  "A good way to begin is to read for only two minutes. If the page won't stick, try reading it aloud.",
  "Attention is like a spotlight. It makes a small area bright.",
].join("\n");

const STORY = [
  "The baker opened his shop before the sun was up. Every morning the street smelled of bread.",
  "“You should go home,” said Marta. “Take the long road and never look back.”",
  "He had to stop twice on the way. Sleep had not come to him for days, and she must have known it.",
  "‘Keep your voice down,’ her father told her. Set in the hills, the village was quiet.",
  "Would you try the other door? Use of the bridge was forbidden that winter.",
  "She never came back. It was a long walk, and the children ran ahead of her.",
].join("\n");

const HINDI = [
  "पढ़ने की आदत धीरे-धीरे बनती है।",
  "हर रात सोने से पहले दस मिनट पढ़ें। फ़ोन को दूसरे कमरे में रखें।",
  "आपको रोज़ थोड़ा टहलना चाहिए।",
  "राजा एक गाँव में रहता था। उसने कई काम किए।",
].join("\n");

describe("advice without AI", () => {
  it("finds what a self-help text tells the reader to do", () => {
    expect(found(HELP)).toEqual([
      "Put the phone in another room before you sit down.",
      "You should also decide, the night before, what you will read.",
      "Each evening, write down one thing that went well.",
      "Never check your messages in bed.",
      "A good way to begin is to read for only two minutes.",
      "If the page won't stick, try reading it aloud.",
    ]);
  });
  it("finds nothing in a story, however much its people order each other about", () => {
    expect(found(STORY)).toEqual([]);
  });
  it("reads Hindi", () => {
    expect(found(HINDI)).toEqual(["हर रात सोने से पहले दस मिनट पढ़ें।", "फ़ोन को दूसरे कमरे में रखें।", "आपको रोज़ थोड़ा टहलना चाहिए।"]);
  });
  it("finds the common ways of giving advice", () => {
    const text = "You shouldn’t check your phone in bed. Eat slowly. Consider keeping a journal. Replace the habit with a better one. Exercise for thirty minutes each morning. You mustn't skip breakfast.";
    expect(found(text)).toHaveLength(6);
    expect(found("हर सुबह टहलने जाएँ। पानी ज़्यादा पिएँ। रोज़ सुबह उठकर ध्यान लगाएँ।")).toHaveLength(3);
  });
  it("leaves a reason alone, which only says why", () => {
    expect(found("The gaps do the work, because each time you have to reach a little further.")).toEqual([]);
    expect(found("It is hard when you need to concentrate.")).toEqual([]);
    expect(found("When you feel tired, you need to rest.")).toHaveLength(1);
  });
  it("keeps the plainest when there are many, in the order of the text", () => {
    const many = Array.from({ length: 30 }, (_, i) => `Write down thing number ${i + 1} today.`).join("\n");
    expect(found(many)).toHaveLength(10);
    expect(found(many)[0]).toContain("number 1 ");
    expect(found(HELP, 2)).toHaveLength(2);
  });
  it("passes over headings, lists' bullets and odd input", () => {
    const text = "Take a walk every day\n• Take a short walk after lunch.";
    expect(findAdvice(text, [{ start: 0, end: 21, heading: true }, { start: 22, end: text.length }], 0, text.length)).toHaveLength(1);
    expect(found("")).toEqual([]);
    expect(adviceScore("Stop.")).toBe(0);
    expect(adviceScore("Set in 1920, the novel follows two sisters.")).toBe(0);
    expect(adviceScore("Sleep is when the brain files the day.")).toBe(0);
  });
  it("goes through a very long text in good time", () => {
    const long = Array.from({ length: 4000 }, () => "The river went on through the valley and nobody thought much about it. ").join("\n");
    const t = performance.now();
    expect(found(long)).toEqual([]);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});

it("recognises practical attention cues and leaves descriptive sentences alone", () => {
  expect(adviceScore("To focus, silence notifications for 20 minutes.")).toBe(3);
  expect(adviceScore("Mute the group before class.")).toBe(3);
  expect(adviceScore("Silence filled the room.")).toBe(0);
});
