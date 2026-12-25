// What the company produces on its opening day, before any AI model is ready
// (PRD 7.1 step 6, "Templates work with no AI").
//
// Honesty rule: nothing here invents facts about the business. Anything the
// user has not told us stays as a [bracket] for them to fill in.

import { spec, buildDepartment, sortFloors } from "./departments";
import { PACKS, STAGES, TEAMS, TIME_EATERS, UNDECIDED, adaptiveQuestions, suggestFloors } from "./onboarding";
import type { DepartmentId, NewApproval, NewCompany, Profile } from "./types";
import { englishName } from "../i18n";

const label = <T extends string>(list: { value: T; label: string }[], v: T | null) =>
  list.find((c) => c.value === v)?.label ?? "not said yet";

export function companyName(p: Profile): string {
  return p.name?.trim() || "My Company";
}

/**
 * The Company Brief: a short text every agent reads instead of the whole
 * history (PRD 7.6, Token Saver method 2). Target about 400 tokens.
 */
export function companyBrief(p: Profile, floors: DepartmentId[]): string {
  const name = companyName(p);
  const details = Object.entries(p.details).map(([k, v]) => `- ${k.replace(/_/g, " ")}: ${v}`);
  return [
    `# ${name}`,
    "",
    "## In one sentence",
    p.sentence.trim() || "[Not described yet]",
    "",
    "## Facts",
    `- Kind of business: ${PACKS[p.pack].label}`,
    `- Stage: ${label(STAGES, p.stage)}`,
    `- Team: ${label(TEAMS, p.team)}`,
    `- Language: ${englishName(p.language)} · Currency: ${p.currency}`,
    `- Most time goes to: ${p.timeEaters.length ? p.timeEaters.map((t) => label(TIME_EATERS, t).toLowerCase()).join(", ") : "not said yet"}`,
    ...details,
    "",
    "## Open floors",
    ...floors.map((f) => `- ${spec(f).name}: ${spec(f).mission}`),
    "",
    "## Rules for every agent",
    "- Agents prepare; the owner approves. Nothing is sent, spent, published, signed or deleted without approval.",
    "- Plain words. Mark anything unknown as unknown. Never invent clients, numbers, reviews or laws.",
    "- Legal, tax, health and employment results are drafts for a professional to check.",
    "",
  ].join("\n");
}

function weekPlan(p: Profile, floors: DepartmentId[]): NewApproval {
  const name = companyName(p);
  const work = floors.filter((f) => f !== "board" && f !== "ceo").map((f) => spec(f).name);
  return {
    departmentId: "ceo",
    title: "Your first-week plan",
    reason: "Every company starts with a short plan you agree with.",
    affects: "Only you. Nothing leaves this computer.",
    canUndo: true,
    content: [
      `## ${name}: week one`,
      "",
      "**This week I will:**",
      `1. Keep the ${work.join(", ")} floor${work.length > 1 ? "s" : ""} focused on what takes your time.`,
      "2. Bring you a morning brief: what was done, what needs you, the top three for today.",
      "3. Put every draft on your Approvals desk. You approve, edit or reject.",
      "",
      "**I need from you:**",
      "- Five minutes a day on the Approvals desk.",
      "- Corrections when a draft is wrong. The floor remembers them.",
      "",
      "**I will never, without you:**",
      "- Send, publish, spend, sign, delete for good or share personal data.",
    ].join("\n"),
  };
}

function replyTemplates(p: Profile): NewApproval {
  const name = companyName(p);
  return {
    departmentId: "support",
    title: "Customer reply templates",
    reason: "You said answering customers takes your time.",
    affects: "Your customers, once you use them. Nothing is sent now.",
    canUndo: true,
    content: [
      "Fill in the [brackets] once; then each reply takes seconds.",
      "",
      "**When will my order arrive?**",
      `> Hello [name], thank you for your order with ${name}! It leaves us within [number] days and usually arrives [number] days later. I'll send you the tracking link as soon as it ships.`,
      "",
      "**Can you make a custom version?**",
      "> Hello [name], yes, we can look at that. Could you tell me [size / color / date needed]? I'll reply with a price and a date within [time].",
      "",
      "**Something went wrong with my order**",
      "> Hello [name], I'm sorry about this. Could you send a photo and your order number? I'll find a solution with you today.",
      "",
      "**Thank you, after a purchase**",
      `> Hello [name], thank you for choosing ${name}. If you like it, a short review or a photo would help us a lot.`,
    ].join("\n"),
  };
}

function postIdeas(p: Profile): NewApproval {
  const product = p.pack === "software" ? "the product" : p.pack === "beauty" ? "a treatment" : "your work";
  return {
    departmentId: "marketing",
    title: "A week of post ideas",
    reason: "You said posting content takes your time.",
    affects: "Your followers, once you publish. Nothing is published now.",
    canUndo: true,
    content: [
      "Seven ideas, one per day. Each one uses only what you already have.",
      "",
      `- **Mon:** behind the scenes. A short video of ${product} in progress.`,
      "- **Tue:** the problem you solve, told in one sentence and one picture.",
      "- **Wed:** a question to your audience. Reply to every answer.",
      "- **Thu:** how it's made or how it works, in three steps.",
      "- **Fri:** a customer moment. Only with their permission, never invented.",
      "- **Sat:** you, the founder. Why you started.",
      "- **Sun:** next week's plan, or a quiet picture. Rest counts.",
    ].join("\n"),
  };
}

function priceWorksheet(p: Profile): NewApproval {
  const c = p.currency;
  return {
    departmentId: "finance",
    title: "Price calculation worksheet",
    reason: "A clear price is the first thing Finance checks.",
    affects: "Only you.",
    canUndo: true,
    content: [
      "Fill in your own numbers. The example only shows the method; it is not your data.",
      "",
      "| Line | Your number | Example |",
      "|---|---|---|",
      `| Materials per unit | [ ] ${c} | 6.00 ${c} |`,
      "| Time per unit | [ ] hours | 0.5 hours |",
      `| What one hour of your time is worth | [ ] ${c} | 20.00 ${c} |`,
      `| Fixed costs per unit (rent, tools, fees) | [ ] ${c} | 2.00 ${c} |`,
      "| Margin you want | [ ] % | 30 % |",
      "",
      "**Price = (materials + time × hourly value + fixed costs) ÷ (1 − margin)**",
      "",
      `Example: (6.00 + 0.5 × 20.00 + 2.00) ÷ 0.70 = **25.71 ${c}** before tax.`,
      "",
      "Tax rules differ by country. Have an accountant confirm the final price.",
    ].join("\n"),
  };
}

function outreachDraft(p: Profile): NewApproval {
  const name = companyName(p);
  return {
    departmentId: "sales",
    title: "First outreach message",
    reason: "You said finding clients takes your time.",
    affects: "The people you send it to. Nothing is sent now.",
    canUndo: true,
    content: [
      "A short first message. Send it only to businesses with a public contact address, one by one.",
      "",
      "> **Subject:** [their company] and [the problem you solve]",
      ">",
      `> Hello [name], I'm [your name] from ${name}. I noticed [one specific, true thing about them]. We help [kind of client] with [result]. Would a 15-minute call next week be useful?`,
      ">",
      "> [Your name]",
      "> If you'd rather not hear from me again, just reply \"no thanks\" and I won't write again.",
      "",
      "**Before sending:** check the one specific thing is true, and keep a note of where you found the contact.",
    ].join("\n"),
  };
}

function genericFirstStep(id: DepartmentId): NewApproval {
  const d = spec(id);
  const checklists: Partial<Record<DepartmentId, string[]>> = {
    operations: ["List your three main suppliers: name, contact, what they deliver, how often.", "Write the opening routine in five steps.", "Note the one tool that breaks most often, and who fixes it."],
    delivery: ["Kickoff: goal, people, deadline, what 'done' means.", "Weekly client update: done, next, needs from the client.", "Handover: files, access, how to get help."],
    product: ["Interview script: 'Tell me about the last time you had this problem.'", "'What did you try? What did it cost you?'", "'If this were solved, what would change?'"],
    engineering: ["One-page spec: who it is for, the one job it does, what is out of scope.", "Test list: the three things that must never break.", "Release checklist: backup, test, approve, release."],
    legal: ["List every contract you have signed, with its end date.", "List the policies your website needs in your country.", "Write the questions you would ask a lawyer."],
    people: ["Role description: mission, three tasks, how success is measured.", "First-day checklist for someone new.", "Holiday calendar for the year."],
  };
  const items = checklists[id] ?? ["Describe the job of this floor in one sentence.", "List three results you expect each week.", "Say what it must never do without you."];
  return {
    departmentId: id,
    title: `${d.name} starter checklist`,
    reason: `A first structure for the ${d.name} floor.`,
    affects: "Only you.",
    canUndo: true,
    content: items.map((i) => `- [ ] ${i}`).join("\n"),
  };
}

const MAKERS: Partial<Record<DepartmentId, (p: Profile) => NewApproval>> = {
  support: replyTemplates,
  marketing: postIdeas,
  finance: priceWorksheet,
  sales: outreachDraft,
};

/**
 * PRD N8: every "I don't know yet" becomes a short note with a common
 * starting point, so not knowing still leads somewhere useful.
 */
export function decisionsToMake(p: Profile): NewApproval | null {
  const open = adaptiveQuestions(p).filter((q) => p.details[q.id] === UNDECIDED);
  const noTime = p.timeEaters.length === 0;
  if (!open.length && !noTime) return null;
  const lines = [
    "You said you don't know yet. That's a good answer: here is a common starting point for each, to keep or change.",
    "",
    ...open.flatMap((q) => [`### ${q.question}`, `A common start: **${q.choices[0]}**. ${q.why}`, "- [ ] Keep it  - [ ] Change to: [your answer]", ""]),
    ...(noTime
      ? ["### What takes most of your time?", `For a company that ${PACKS[p.pack].describe}, the floors opened first are the usual ones. Keep a simple time log for one week, then open the floor that matches the biggest block.`, ""]
      : []),
  ];
  return { departmentId: "ceo", title: "Decisions to make this week", reason: "You answered \"I don't know yet\" during setup.", affects: "Only you.", canUndo: true, content: lines.join("\n"), kind: "doc:ceo:decisions" };
}

/** The plan plus three pieces of work, one per open floor. */
export function starterWork(p: Profile, floors: DepartmentId[]): NewApproval[] {
  const pieces = floors
    .filter((f) => f !== "board" && f !== "ceo")
    .slice(0, 3)
    .map((f) => (MAKERS[f] ?? (() => genericFirstStep(f)))(p));
  const decide = floors.includes("ceo") ? decisionsToMake(p) : null;
  return [weekPlan(p, floors), ...(decide ? [decide] : []), ...pieces];
}

/** Everything the Rust core needs to open the company folder. */
export function planCompany(p: Profile, floors: DepartmentId[] = suggestFloors(p)): NewCompany {
  return {
    name: companyName(p),
    profile: p,
    brief: companyBrief(p, floors),
    departments: sortFloors(floors.map((f) => buildDepartment(f, p))),
    approvals: starterWork(p, floors),
  };
}
