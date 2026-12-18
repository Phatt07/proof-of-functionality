# Contributing

Bug reports with the take's `result.json` are the most useful thing you can send. Check it for private data first.

## Set up

```bash
npm run setup   # Playwright and Chromium, into ~/.cache/poof
npm test        # runs the real recorder on the sample cart; takes a minute or two
```

To try your changes in Claude Code, start it with `claude --plugin-dir /path/to/proof-of-functionality`.

## Where things are

- `skills/poof/SKILL.md`: what the agent is told to do
- `skills/poof/scripts/poof.mjs`: the recorder, one file
- `examples/cart/`: the sample app. `base` is the working cart, `feature` adds the planted bug, `fixed` is the answer

## Ground rules

- No new dependencies without a strong reason. Playwright is the only one.
- The recorder decides the verdict. Changes that let a take pass more easily need a test showing why that is right.
- Uploading stays opt-in.
- `SKILL.md` stays agent-neutral: only fields from the [Agent Skills spec](https://agentskills.io/specification), and no
  variables that only one agent fills in.
- If you change the recorder's behavior, add a test that fails without your change.
- PRs that change what the video looks like should include a take. Use `/poof`.
