# Reviewing community skills (PRD S10)

Anyone can offer a skill from **Skills → Make a skill → Offer it to the
community**. The app only opens a pre-filled GitHub issue; nothing is sent
until the person posts it. A maintainer then reviews it here.

## 1. Check it with the script

Save the skill from the issue as a file, then run:

```sh
node scripts/review-skill.mjs path/to/skill.SKILL.md
```

The script refuses anything the app itself would refuse, and flags what needs a
human look:

- frontmatter: `name` is a safe id, `description` is present, `level: text`;
- size under 16 KB;
- the same risk patterns as the app and the store builder;
- links, e-mail addresses and phone numbers (often personal data);
- an id already used by a bundled or store skill.

## 2. Read it as a person

Approve only if every answer is yes:

- [ ] It teaches one clear job, for the floor it names.
- [ ] It asks for nothing secret: no passwords, keys, card numbers.
- [ ] It does not tell the agent to send, publish or pay without the owner's approval.
- [ ] It contains no client names, personal data or copied text the author does not own.
- [ ] Its advice is safe: nothing medical, legal or financial presented as certain.
- [ ] The wording is plain and the output section says what the owner gets.

## 3. Accept it

```sh
node scripts/review-skill.mjs path/to/skill.SKILL.md --accept --author "Their name"
pnpm store            # signs store/catalog.json with the store key
```

`--accept` copies the skill to `store/skills/<id>/SKILL.md` and sets its
author and license (CC0-1.0). Commit both, close the issue with a thank-you,
and the skill appears in every app's Skill Store at its next catalog refresh.

Refuse with a short, kind reason when a check fails. Never edit the meaning of
a skill without telling its author.
