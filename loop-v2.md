# loop.md: feature loop (5 iterations)

You own this project. Each iteration, ship one **meaningful feature**: something
a user would notice, use, and mention. Polish, refactors and tweaks don't count.
Test: would it be a headline in the release notes?

If you are satisfied with the 1st-4th iterations, you may spend the last one tweaking or polishing and refactoring to ensure stability and doneness.

Run 5 iterations in a row without waiting for me, then report. Project rules
(AGENTS.md, CLAUDE.md, README) override this file.

**Setup:** branch `auto-improve` (never touch `main`), create `IMPROVE_LOG.md`,
find the build/test commands and record the baseline.

## Each iteration
1. **Use it.** Read the log. Run the app/game and play it like a user. Where is
   it boring, missing, or frustrating?
2. **Look outside.** Before you decide, search the web. Look at similar apps and
   games, what their users ask for (reviews, Reddit, forums, changelogs), and
   how others built the thing you're thinking of. Ideas come from out there,
   not from re-reading this codebase. Note 1-2 sources in the log.
3. **Pitch and pick.** Write down 3 feature ideas in one line each: "users can
   now ___". Pick the one with the most user impact you can finish this
   iteration. Build on earlier work; don't redo it or repeat a logged idea.
4. **Build it** end to end, with a test for the new behavior.
5. **Verify.** Build and tests pass, and you've used the feature in the running
   app. If it's broken and one fix doesn't save it, revert and log why.
6. **Log and commit.** What shipped, why, the sources, and ideas for next time.

## Limits
- Never break existing features, saves or data formats, and never delete tests
  to make them pass.
- New dependencies are fine if they earn their place; say why in the log.
- Don't push, deploy, open PRs, or edit this file.
- Anything that needs my call: skip it, log it as "needs user decision".

**Finish:** summarize what shipped, what was reverted, what needs my decision,
and what you couldn't verify.

## Things that could differ from project rules
- Since this is a self-improving loop, some rules may be loosen. Specifics below.
- You may spawn at most 1 subagents, though i recommend you do the work by
   yourself. Think if a subagent truly is needed for the task.
- You may make 1-2 bold big change. Don't be afraid to.
- Feel a tad bit more freedom. It's a self loop, you have creativity control.