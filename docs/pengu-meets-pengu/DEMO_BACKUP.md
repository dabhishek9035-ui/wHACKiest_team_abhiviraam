# Pengu Meets Pengu: backup demo video script

Record this the day before, on two laptops (or two app windows: **Dev** on the left, **Riya** on the right). Aim for about 2:30. Play it if the venue check fails.

**Setup**
- Turn on screen capture with system audio.
- Start both agents and the relay (`wss://` on 443 if possible).
- Both pets are on screen.
- Use large font and dark mode off.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00 | Both desktops, both pets idle | "Pengu is a desktop assistant. Today Dev's Pengu meets Riya's Pengu." |
| 0:10 | Dev: Friends tab → **Create invite**. Copy the code. Riya pastes it and clicks **Accept**. Both show a green dot | "Pairing is one code, shared once. After that, everything is end-to-end encrypted. The relay only forwards sealed boxes." |
| 0:30 | Dev types in chat: *"Ask Riya if she's free Thursday at 4"* | "Dev just asks his own Pengu." |
| 0:38 | The approval dialog shows **Send a question to Riya** with the exact question and options. Dev clicks Approve | "Nothing leaves without Dev seeing the exact words." |
| 0:45 | Dev's pet walks off-screen ("Pengu went to Riya's Pengu…"). A visitor Pengu walks in on Riya's side with a card | "Dev's Pengu walks over. Riya sees a card, not a chat message." |
| 0:58 | Close-up on Riya's card: the **untrusted** badge and the buttons Yes and No | "A friend can only make a request. Their text never reaches Riya's AI, and it can't run tools on her machine." |
| 1:08 | Riya clicks **Yes** → the approval shows **Reply to Dev: Yes** → Approve | "Riya answers with one tap. Her model was never called." |
| 1:18 | Dev's pet walks home: "Riya answered: Yes" | "The answer comes home." |
| 1:28 | Dev: Friends tab → **Find a time**: "Project sync", with Wed 11 AM and Thu 4 PM → Review and send → Approve | "The same idea works for finding a meeting time…" |
| 1:40 | Riya: **Agree: Thursday 4 PM** → Approve. Dev's pet: "Riya agreed on Thursday 4 PM" | "…she picks a slot, or says none of these work." |
| 1:52 | Dev: **Nudge**, "Please review the slides". Riya: **On it**. Dev sees "Riya is on it" | "And a gentle nudge." |
| 2:02 | Terminal: `peer.hostile.test.ts` passing, plus a scroll of the attacks | "We tested a malicious friend who holds the real keys: prompt injection, fake tool calls, replays, forged replies, floods. None of it reaches the model, a tool or an approval." |
| 2:18 | Settings → **Privacy Mode** on. The Friends tab shows peers off | "And one switch turns it all off." |
| 2:25 | Both pets side by side | "Pengus carry requests, never commands." |

**Recording tips**
- Before recording, clear old cards and stop any old Pengu windows so no stale state shows.
- If a walk looks late on camera, cut the wait. Don't speed up the walk.
- Export at 1080p. Keep a copy on a USB stick and one offline on the presenter laptop.

**One-line fallback, if even the video fails:** run the integration and hostile tests live:

```
cd services/agent
node --import tsx --test test/peer.integration.test.ts test/peer.hostile.test.ts
```
