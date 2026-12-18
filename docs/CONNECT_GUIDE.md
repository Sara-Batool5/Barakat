# Connecting your kitchen data (for restaurants and hotels)

This is for the **Restaurant** account. If you only want to donate a few items, the **Donor** account (photo upload) is simpler.

## What happens
1. You give the agent your kitchen numbers (a file, or a live feed from your system).
2. The agent works out which food is likely to be left over, checks it can still be rescued safely, and writes a **proposal**.
3. A member of your staff opens **Surplus proposals**, checks the food, changes the portions if needed, and approves.
4. Only then does the usual rescue start: safety check, fridge match, volunteer offer, delivery, impact record.

Nothing is donated without a person approving it.

## Option A: upload a file
Export your stock or production list as a CSV file (in Excel: Save As, then CSV) and upload it on **Connect data**. Use **Download a sample file** to see the shape.

The agent understands these columns (names can vary; capital letters and spaces do not matter):

| Column | Meaning | Example |
|---|---|---|
| `name` | The item (required) | Chicken biryani |
| `prepared` | Portions made | 120 |
| `sold` | Portions sold or served so far | 74 |
| `remaining` | Portions left now (if you give this, `prepared` and `sold` are not needed) | 46 |
| `prepared_at` | When it was made: `15:30` (today, Dubai time) or a full date and time | 15:30 |
| `expected_per_hour` | How many you expect to sell per hour from now (optional) | 5 |
| `category` | One of the BARAKAT categories (optional; the agent works it out from the name) | cooked_chilled |
| `storage` | `chilled` or `ambient` (optional) | chilled |
| `shelf_life_hours` | Your own hold time (optional; shortens the safe window) | 4 |

Minimum: a name, and either `remaining`, or `prepared` and `sold`. Cooked food, sandwiches, salads and desserts also need `prepared_at`, to start the safe-window clock.

## Option B: a live feed from your system (API key)
On **Connect data**, press **Create an API key**. Copy the key (it is shown once). Your kitchen or till system sends a snapshot like this:

```
curl -X POST https://YOUR-SITE/api/connect \
  -H "x-api-key: brk_your_key" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"name":"Chicken biryani","prepared":120,"sold":74,"prepared_at":"15:30","expected_per_hour":5}]}'
```

- Send at most one snapshot every 10 seconds (the answer is 429 if you send faster).
- Up to 300 items per snapshot.
- The answer says whether a proposal was made: `{ "ok": true, "proposalId": "...", "candidates": 5, "totalPortions": 88 }`.
- Keep the key secret, like a password. Creating a new key stops the old one. Only a fingerprint of the key is stored.

## Option C: sample kitchen data
Press **Simulate kitchen data** to see the whole flow without connecting anything. It builds an end-of-day hotel kitchen around the current time. It is sample data.

## Settings
- **Closing time** (Dubai): when service ends. The agent compares what is left with what you are likely to sell before then.
- **Smallest donation**: the agent only proposes a donation of at least this many portions in total.

## How the agent decides (so you can check it)
For each item:
1. **Name it.** Use your `category` if given; otherwise match the name against known dishes (English and Arabic); otherwise, if a Gemini key is set, ask Gemini to label the unknown names. Unknown items are not proposed.
2. **Never rescue red-tier food.** Raw meat or fish, and food returned from customers' plates, are always skipped.
3. **Count what is left.** `remaining`, or `prepared` minus `sold`.
4. **Expect sales.** Sales per hour (your `expected_per_hour`, or sales so far divided by hours since preparation) times hours until closing. After closing, nothing more is expected.
5. **Keep a reserve.** Spare portions = remaining minus 1.1 times the expected sales (rounded down).
6. **Check the safe window.** The safe time runs from when it was prepared for the category's limit (for example 6 hours for cooked chilled food). Items with less than 90 minutes left are not proposed, because a rescue needs time.
7. **Group and propose.** If the total of spare portions reaches your smallest donation, one proposal is made. A newer proposal replaces an older undecided one.

Every skipped item is listed with its reason.

## What staff check before approving
- Pick the items and portions to donate.
- Enter the storage temperature of chilled food (the safety rules still apply: chilled food above 5 C is rejected).
- Mark any allergens present, and choose the collection window.
- Tick that they have checked the food themselves.

## Limits (be open about these)
- The surplus estimate is a forecast from the numbers you give it, not a guarantee. It improves when you send a sales pace.
- The agent cannot see temperatures; that is why a person enters it.
- The safe-window hours are BARAKAT's own defaults, not Dubai Municipality figures (see `SOURCES_AND_CLAIMS.md`).
- There is no ready-made link to a specific till system. The file and the API key work with anything that can export or send the numbers.
