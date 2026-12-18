# BARAKAT: Step 14 (Donor and Restaurant accounts, connect your data), version 0.14.0

React + Vite + TypeScript + Tailwind CSS + Framer Motion + Supabase + Leaflet + Vercel functions (Gemini). English and Arabic (right-to-left).
This zip contains everything from Step 1 to Step 14. Nothing in the existing app was removed, and the existing photo flow works as before.

## What is new
- **Two account names.** The original account is now called **Donor**: anyone (a restaurant, a business or a person at home) can share surplus food with a photo, exactly as before. The new account is called **Restaurant**.
- **Connect your data** (Restaurant account). A restaurant or hotel connects its kitchen numbers by uploading a CSV file, by a live feed from its own system (an API key), or with simulated data for demonstrations. Closing time and the smallest donation are set on the page.
- **The agent finds the surplus by itself.** It reads the numbers, works out which food is likely to be left over before closing, checks it can still be rescued safely (never red-tier food, at least 90 minutes of safe time left), and writes a **proposal**. Unknown dish names are labelled by Gemini when a key is set. Every item shows why it was proposed or skipped.
- **A person approves** (human in the loop). On **Surplus proposals** a member of staff sees the proposal, the fridges and volunteers that could collect it (a preview, nothing is reserved), changes portions, enters the storage temperature, marks allergens and confirms they checked the food. Only then does the existing rescue run: safety check, fridge match, volunteer offer, delivery, impact.
- The Restaurant account can also still send a photo, and it has My batches and Impact like the Donor account.
- A new demo account on the sign-in page: **Restaurant demo** (a hotel). The **Donor demo** is the old restaurant demo.
- See `docs/CONNECT_GUIDE.md` for the file format, the API key and exactly how the agent decides.

## Update the website (no local software)
1. Upload the contents of this folder to GitHub (**Add file > Upload files**), replacing existing files. If GitHub complains about too many files, upload in two batches (`api`, `public`, `supabase` first).
2. In the Supabase SQL Editor run **`supabase/16_roles.sql` first, on its own**, and when it finishes run **`supabase/17_connect.sql`**.
3. No new keys. Redeploy on Vercel if it does not redeploy itself.
4. Sign in as the Coordinator and open **System check**: the new line "Connect-your-data tables are ready" should be green.

## Try it
1. Sign in as the **Restaurant demo**. Home shows "Let the agent find your surplus".
2. **Connect data** > **Simulate kitchen data**. The agent reports how many portions it found.
3. **Surplus proposals**: read why each item was proposed, open "items not proposed" to see the skipped ones and their reasons, look at the collection options, tick the confirmation and press **Approve**. The result shows the safety check and the fridge match.
4. Sign in as the **Volunteer demo** and accept the offer, as before.
5. Try **Upload a file** with the sample file (download it on the same page).
6. Sign in as the **Donor demo** to see that the photo flow works as before.

## Notes
- The estimate of surplus is a forecast from the numbers it is given, not a guarantee, and a person approves every donation.
- There is no ready-made link to a specific till system; the file and the API key work with anything that can export or send the numbers.
- All records are fictional sample data.

---

# Earlier versions (Step 13 and before)

## What is new in Step 13 (in the app)
- **Evidence page** (coordinator menu): the numbers the championship guide asks for (accuracy, time per task, cost per task, human input), worked out from **real** test rescues only (sample data is excluded). It shows the sample size behind each number, and a **Copy numbers for the slides** button gives you text to paste into slide 7. No new SQL: the server reads the data with the existing service key.
  - Completed rescues: delivered out of the batches the safety gate let through.
  - Needed a person: batches that were escalated or decided by a coordinator.
  - Median time to match a fridge, and to delivery (demo volunteers move faster than real ones; say so).
  - Photo reading kept as read: how many of the items the AI read kept their category after the restaurant's edits, with the average confidence.
  - AI cost per task: readings per task times a price you can change (default is about $0.0013 a photo, an estimate).
- **QR code card for judges** (coordinator home): your website link and a QR code with a Download button. Paste it on the closing slide.
- The two `api` functions `evidence` and `health` are self-contained and coordinator-only.

## Update the website (no local software)
1. Upload the contents of this folder to GitHub (**Add file > Upload files**), replacing existing files. If GitHub complains about too many files, upload in two batches (`api`, `public`, `supabase` first). Vercel installs the new QR library (`qrcode`) by itself.
2. No new SQL and no new keys. Redeploy on Vercel if it does not redeploy itself.

## Collect your real evidence before you finish the deck
1. Submit 15 to 20 rescues as the restaurant demo, at least 8 with your own food photos (the demo dish shortcuts attach a picture of an illustration, so they do not test the photo reading). Include a few the rules should reject.
2. Accept and deliver most of them as the volunteer demo; decline or ignore a few; send one or two to the review queue.
3. Open **Evidence**, press **Copy numbers for the slides**, and fill the orange fields on slide 7 of the deck. State how many tests you ran.
4. Do not use **Clear my test batches** until you have copied the numbers.

## Notes
- All records are fictional sample data. Do not present sample-data totals as real-world results.
- See `docs/SOURCES_AND_CLAIMS.md` for what is sourced and what is our own rule.

---

# Earlier versions (Step 12 and before)

## What is new in Step 12
- **Scheduler**: the agent now keeps working when nobody has the website open (offers lapse and move on, retries happen, batches expire). It also keeps the free Supabase project from going idle. Set up with `supabase/15_scheduler.sql` (two small edits) and a `CRON_SECRET` key in Vercel.
- **System check** (coordinator menu): one page that tells you, in plain words, whether the website keys, database setup, photo storage and scheduler are all in place, and exactly how to fix any red line. It never shows a secret.
- **Security headers** on every page (`vercel.json`).
- **Docs**: `docs/DEPLOYMENT_CHECKLIST.md` (keys, SQL order, scheduler, before-the-day and before-a-real-launch lists), `docs/TEST_PLAN.md` (10-minute smoke test, full test matrix, bug report form), `docs/LIMITS_AND_RECOVERY.md` (free-plan limits, what to do when something breaks, plan B for demo day).

## Update the website (no local software)
1. Upload the contents of this folder to GitHub (**Add file > Upload files**), replacing existing files. If GitHub complains about too many files, upload in two batches (`api`, `public`, `supabase` first).
2. In Vercel add the key `CRON_SECRET` (see `docs/DEPLOYMENT_CHECKLIST.md`) and redeploy.
3. Edit and run `supabase/15_scheduler.sql`.
4. Open **System check** as the coordinator and press **Run the check**.

## Try it
1. Coordinator > **System check**: the Scheduler line is red at first, then green two to four minutes after step 3.
2. Submit a demo dish as the restaurant, decline the offer as the volunteer, then close every window and wait five minutes: the offer still moves on (the scheduler did it). Check the restaurant's My batches later.
3. Work through `docs/TEST_PLAN.md`, starting with the 10-minute smoke test.

## Notes
- Arabic text was written by an AI assistant: have a native speaker proofread it before submitting.
- All records are fictional sample data.

---

# Earlier versions (Step 11 and before)

## What is new in Step 11
- **"Coming next" card removed** from every dashboard, with its unused text.
- **Demo controls** (coordinator home, only while demo mode is on):
  - **Refresh demo data**: puts the sample rescues back in a live-looking state. No more opening the SQL Editor before a presentation.
  - **Clear my test batches**: deletes the batches created while testing and resets fridge stock, reservations, ESG points and volunteer availability to the sample baseline (with a confirmation step). Sample data and accounts stay.
- **Demo dish shortcuts** (restaurant, New surplus): four ready examples (cooked dish, bakery, sealed chilled pack, and one that needs a coordinator). Each fills the form and attaches a sample picture, so a demonstration never depends on a camera. The restaurant home has a "Try a demo dish" button. Your own photo still goes through the real photo reading.
- **Landing page for judges**: "Why it is a real agent" (four proof points) and "Try it" (what to do in each demo account).
- **Sourced numbers** (see `docs/SOURCES_AND_CLAIMS.md`):
  - Meal weight 0.54 kg (1.2 pounds per meal, the convention used by Feeding America and ReFED).
  - CO2e 2.5 kg per kg of food (derived from the FAO 2013 food wastage footprint, a global average).
  - The 5 C cold limit follows Dubai Municipality requirements.
  - The Impact page and the report now list their sources and say the figures are estimates. The time limits (how many hours each food stays safe) and the ESG points are BARAKAT's own rules, and the app says so.
- **Finishing**: loading skeletons instead of plain text, pages load on demand (faster first load), a "Skip to content" link for keyboard users, and a security fix (the housekeeping and demo database functions can no longer be called by signed-in users).

## Update the website (no local software)
1. Upload the contents of this folder to GitHub (**Add file > Upload files**), replacing existing files. If GitHub complains about too many files, upload in two batches (`api`, `public`, `supabase` first).
2. In Supabase SQL Editor run `supabase/14_demo_mode.sql` (and 12 and 13 if not yet done).
3. No new keys. Redeploy on Vercel if it does not redeploy itself.

## Test it
1. **Coordinator demo**: Home shows **Demo controls**. Press **Refresh demo data**, then open the Live map: the sample rescues are live.
2. **Restaurant demo**: Home > **Try a demo dish** opens New surplus with a cooked dish and picture filled in. Press Submit. Try the other three shortcuts too (the last one goes to the coordinator's Review queue).
3. **Coordinator demo**: Impact now shows a **Sources** list under "How these numbers are calculated". Download the report and check the sources appear at the bottom.
4. **Coordinator demo**: press **Clear my test batches** and confirm. Check that the Activity and Impact pages no longer show the batches you made while testing.
5. Landing page: scroll to "Why it is a real agent" and "Try it". Press Tab once at the top of any page: a "Skip to content" link appears.
6. Switch to Arabic and look at the new sections.

## Notes
- Arabic text was written by an AI assistant: have a native speaker proofread it before submitting.
- Before a real launch, switch demo mode off (see `supabase/README.md`) and remove the demo accounts (`supabase/08_remove_demo_accounts.sql`).
- All records are fictional sample data.

---

# Earlier versions (Steps 9 and 10, and before)

## What this version fixes (from your testing)
1. **Offers never reached the demo volunteer.** The sample data had Bilal Sharma "busy" with a sample trip, and the dispatcher counted sample trips as real, so it skipped him. Sample trips no longer block anyone. Offers to signed-in volunteers now last **15 minutes** (demo volunteers still answer in about a minute), and a wrong clock on your computer can no longer make an offer look expired: the app now uses the server's clock. An offer that ran out now shows as "No reply" instead of "Offered".
2. **Choose whom to play.** Signed in as the Volunteer demo, a card at the top of Home and Jobs lets you pick any sample volunteer. Volunteers who currently hold an offer are listed first, and a button switches straight to them. Signed in as the Fridge host demo, you can pick which fridge you look after (fridges with deliveries on the way first).
3. **Fridge host dashboard.** The fridge host's home now has "Incoming to your fridge": every batch headed there, with photo, restaurant, items, the safe-window clock and status.
4. **Real photos for volunteers and fridge hosts.** Volunteers see the photo of batches they have a job on, and hosts see photos of batches headed to their fridge (instead of the illustration).
5. **Sealed items would not submit.** Cooked food, sandwiches and desserts need a preparation time by the rules; if the photo reader (or you) picked one of those categories for a sealed product, "Not applicable" could not be used. Now: there is a new category **Sealed chilled packs** for factory-sealed chilled products (needs a temperature, no preparation time); the preparation field is marked required (with a hint) only when it really is required, says "Not needed" when it is not, turns red if missing, and the page scrolls to the problem list when something blocks the submit.
6. **Testing the review queue.** The form has a new tick box, **Ask a coordinator to check this batch before it is listed**. Those batches go to the Review queue (with the clock running) even if the photo reading was confident.

## Update the website (no local software)
1. Upload the contents of this folder to GitHub (**Add file > Upload files**), replacing existing files. If GitHub complains about too many files, upload in two batches (`api`, `public`, `supabase` first).
2. In Supabase SQL Editor run `supabase/13_demo_fixes.sql` (and `12_dispatch.sql` if you have not yet).
3. No new keys. Redeploy on Vercel if it does not redeploy itself.
4. Run `select public.refresh_demo_data();` before a test session.

## Test it
1. **Volunteer demo** (window 2): the "Play as which volunteer?" card shows Bilal Sharma. Leave it on him.
2. **Restaurant demo** (window 1): submit an amber dish. Within a few seconds Window 2 > Jobs shows the offer with Accept, Decline and a 15 minute timer. Accept, pick up, deliver. If the offer went to someone else, the card in window 2 lists that volunteer first: tick the "Switch to ..." button and the offer appears.
3. **Sealed item:** submit "Sealed juice bottles" (category Sealed beverages, preparation "Not needed") and a yoghurt pack (category Sealed chilled packs, chilled 3.5 degrees). Both submit.
4. **Review queue:** submit any batch with "Ask a coordinator to check..." ticked. Coordinator demo > Review queue shows it with your photo. Try Decline, then check the restaurant's My batches shows the reason.
5. **Fridge host demo:** open Home. Pick the fridge your batch is going to (the one with "incoming" is listed first) and the batch appears under Incoming with its photo.
6. **Dashboards:** the volunteer's and the host's Recent rescues now show real photos for batches they are part of.

React + Vite + TypeScript + Tailwind CSS + Framer Motion + Supabase + Vercel functions (Gemini for photos). English and Arabic (right-to-left).
This zip contains Steps 7 and 8 together.

## What is new in Step 8
- **Review queue** (coordinator accounts). Every batch the agent was not sure about, with the photo (the real one if uploaded), items, tier, the reason it needs a human ("photo reading only 62% confident", "no volunteer accepted"), and the safe-window clock.
  - **Approve**: the batch goes back to listed and the agent starts a fresh round (new fridge match, new offers, even to volunteers who declined before).
  - **Decline**: pick a reason (photo too unclear, looks unsafe, details missing, other) and an optional note. The restaurant sees the reason.
  - **Show agent reasoning**: the safety checks (who decided, passed or not, confidence, reasons) and the full timeline.
  - Every decision is saved as a coordinator safety check and a timeline entry.
- **Agent activity** (coordinator accounts). A live view of what the agent is deciding:
  - four numbers: agent decisions in the last 24 hours, share of recent batches handled without a human, median time to match a fridge, batches waiting for a coordinator
  - a pipeline: waiting for the agent, looking for a fridge, waiting for a volunteer, in transit, needs a coordinator
  - a live feed of every event (updates the moment the agent writes one, with a 15 second refresh as backup), with a switch to hide sample data
- The coordinator home page links to both.

## What came with Step 7 (in this same zip)
Fridge matching, volunteer dispatch, the volunteer Jobs page, delivery with impact recording, demo volunteers that move on their own, and real photos on the coordinator dashboard. See `docs/DATA_MODEL.md`.

## Update the website (no local software)
1. Upload the contents of this folder to GitHub (**Add file > Upload files**), replacing existing files. If GitHub complains about too many files, upload in two batches (`api`, `public`, `supabase` first).
2. In Supabase SQL Editor run `supabase/12_dispatch.sql` (Step 7; skip if already done). Step 8 needs no new SQL.
3. No new keys. Redeploy on Vercel if it does not redeploy itself.
4. Before testing, run `select public.refresh_demo_data();` in the SQL Editor so the sample batches look live.

## Test Steps 7 and 8 together
Use two windows: one normal, one private (so you can be two people at once).
1. **Restaurant demo** (window 1): New surplus, submit an amber dish (photo, cooked, chilled 3.5 degrees, prepared 1 hour ago). Result: Listed, fridge matched, offer sent.
2. **Volunteer demo** (window 2): Jobs. Accept, "I have picked it up", "I have delivered it". Back in window 1, My batches ends as Completed.
3. **Coordinator demo** (window 3, or after signing out): Review queue shows the sample batch from Zaytoun Mezze Bar waiting for a decision. Open "Show agent reasoning". Press Approve.
4. **Agent activity** (coordinator): watch the feed show the approval, the fridge match and the offer. The offer goes to the Volunteer demo, who can accept it in window 2.
5. Submit another batch, and this time press Decline in Jobs (or ignore it for 6 minutes): the next offer goes to a demo volunteer, who accepts and delivers by themselves in a few minutes while someone has the app open.
6. In Review queue, try Decline on another escalated batch and check that the restaurant sees the reason in My batches.
- A blurry or odd photo in New surplus often gets a low confidence and lands in the review queue by itself.

## Checklist
- Coordinator sidebar: Dashboard, Review queue, Agent activity, Live map, Impact
- Approve and Decline both work and the list refreshes
- Agent activity numbers and the pipeline move as you test
- Arabic: Review queue and Agent activity switch to Arabic right-to-left
- If something fails, send me the message on screen. "Run supabase/12_dispatch.sql" means that file is missing.

## Notes
- The agent's background housekeeping runs while someone has the app open. A production version would use a scheduler.
- "Handled without a human" and "time to match" include sample data unless you switch it off.
- Safety thresholds and impact factors are placeholders. BARAKAT screens food; it does not certify it.
- All records are fictional sample data.
