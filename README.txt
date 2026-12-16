GRADEIT - AI CONDITION GRADING

HOW IT WORKS
1. Upload up to 12 photos, or a video (6 still frames are taken from it). iPhone HEIC photos
   are converted automatically. Optionally add a short description.
   Press "Analyse item" to grade. The graded photos are then made straight away, with no
   extra questions. After adding more photos, press "Re-analyse" to update the grade.
2. Optional owner code: if the database is switched on (see below), GradeIt shows a 4-letter
   code. The seller writes it on paper and puts it next to the item in one photo. The AI checks
   it, and buyers see "Owner code photo" on the check page.
3. The AI identifies the product (name, brand, model, one of 56 categories, subcategory).
   You can correct anything and press "Re-analyse with my corrections".
4. PHYSICAL condition (0-10) is graded from the photos. Claude grades the photos TWICE at the
   same time and the two results are averaged (more consistent). If the two gradings disagree
   a lot, the confidence is lowered.
5. FUNCTIONAL tests: the AI writes a checklist for that exact product. It never tests anything
   itself. The seller does each test and marks it Passed / Failed / Not tested. Labels and the
   check page say "Seller tested", never "verified".
6. OVERALL grade (scoring.js, shared by the page, the check page and the server):
   - No working parts: overall = physical.
   - No tests done yet: overall = physical, and the label says "Function not tested".
   - Otherwise: average of physical and functional, at most 2 points above the weaker of the
     two. A failed critical test caps functional at 3 and overall at 4.
   - Critical tests count 3 times as much as normal tests.
   - All grades are rounded to the nearest 0.5.
7. PHOTO QUALITY: photos under 800 px are flagged. Photos are sent to the AI at 1280 px.
   The AI rates each photo (Good / Fair / Poor). When it's unsure, the grade shows a likely
   range and the graded photos are marked "Provisional" (they are always created).
8. GRADED PHOTOS: 4 layouts, preview, download in full quality (up to 5000 px).
   Originals are not changed. Labels show "Check: yoursite/check · GI-XXXXXX".
   With the database on, the strip, seal and frame labels also get a QR CODE ("QR code to the
   grade report" option). Scanning it with a phone camera opens the check page for that item.
   The minimal tag has no QR code. The QR codes are made on the page itself (qr.js).
9. CHECK A GRADE (yoursite/check): buyers type the code and see what GradeIt recorded:
   the physical grade, small copies of the graded photos, defects, and the seller's test
   results (clearly marked as reported by the seller). The seller cannot change the
   physical grade or delete the AI's tests.
   "Why this grade" shows how the overall grade was worked out, and the physical grade part
   by part (general appearance, scratches & marks, wear & tear, discoloration, damage,
   missing parts, cleanliness, compared with new), each with the AI's note.
   (Grades made before this update don't have the part-by-part scores.)
9b. CREATE A LISTING: ready-made title and description (condition, defects, seller tests and
    the check link), editable, with Copy buttons and buttons that open the "new listing" page of
    Vinted and Facebook Marketplace (other items) or Car.gr and Facebook Marketplace's vehicle
    form (vehicles). On phones, "Share" sends the graded photos to another app and copies the text.
    None of these marketplaces lets other sites post listings for a user, so the seller adds
    the photos and pastes the text there.
10. MY GRADES: every grade is saved automatically on that device (browser storage), with its
    photos, tests and edits. "Open" brings it back exactly as it was, to download the graded
    photos again or update the tests. The last 30 grades are kept. Not synced between devices.
11. AUTHENTICITY RED FLAGS: for branded items that are often faked (watches, sneakers, designer
    clothes and bags, sunglasses, jewellery, perfume, branded electronics, trading cards), the AI
    looks for visible signs of a fake. It shows either "Red flags found" (with what it saw and
    the photo) or "No red flags found", on the results and on the check page, always with the
    note that this is not an authentication. It never says an item is authentic.
    It does not change the grade and is not printed on the labels.
12. LANGUAGES: English, French, Spanish, Italian, German, Polish, Greek. Pick the language with
    the flag at the top right. The AI also writes its notes in the chosen language.
    Texts are in i18n.js.

GRADE COLOURS (the score is rounded down for the colour, so 8.5 is purple)
10 light gold #e6cc80 · 9 orange #ff8000 · 8 purple #a335ee · 7 blue #0070dd ·
6 green #1eff00 · 5 white #ffffff · 4 grey #9d9d9d · 3 dark grey #808080 ·
2 very dark grey #595959 · 1 almost black #333333 · 0 black #000000
(The colours are in scoring.js.)

FILES (upload ALL of these to GitHub)
- index.html      The main page.
- check.html      The "Check a grade" page for buyers.
- img/           The GradeIt logo (header, browser tab icon, phone home-screen icon).
- favicon.ico     The small browser tab icon.
- privacy.html    The privacy policy (GDPR), English and Greek. Fill in your name, address and
                  email at the top of the file (the OWNER block).
- scoring.js      Grade calculation and colours.
- i18n.js         All texts in all languages.
- qr.js           Makes the QR codes on the labels.
- flags.js        The flag language picker at the top of every page.
- categories.js   The 56 categories (incl. Cars, Motorcycles, Vans & Vehicles), subcategories and standard tests.
- api/grade.js    Grades the photos with Claude (holds the secret key). Visitor limits.
- api/check.js    Shows a saved grade; saves the seller's test results.
- api/start.js    Gives out the owner code.
- lib/store.js    Talks to the database.
- package.json    Tells Vercel to install the Anthropic library.
- vercel.json     Makes yoursite/check work (without ".html").
(The .claude folder is only for testing on this computer. Don't upload it.)


HOW TO PUT THIS ONLINE

1. Anthropic API key: console.anthropic.com > API Keys > Create Key.
   Set a monthly spend limit there too (Settings > Limits).
2. GitHub: upload all the files above to your gradeit repository (Add file > Upload files).
3. Vercel: Settings > Environment Variables:
     ANTHROPIC_API_KEY = (your key)
   Then Deployments > ... > Redeploy.

4. THE DATABASE (free, about 5 minutes) - switches on visitor limits that work across
   servers, check codes, the check page and owner codes:
   - In Vercel, open your project > Storage > Create Database (or "Browse Marketplace").
   - Choose "Upstash" > Redis (free plan), pick a region near your users, Create.
   - Connect it to your gradeit project (all environments).
     This adds KV_REST_API_URL and KV_REST_API_TOKEN automatically.
   - Deployments > ... > Redeploy.
   Without the database the site still works, but: no check codes, no owner code, and the
   visitor limit only counts per server, so it is much weaker.

OPTIONAL SETTINGS (Vercel > Settings > Environment Variables, then Redeploy)
- GRADEIT_LIMIT_PER_HOUR   Gradings per visitor per hour. Default 10.
- GRADEIT_DAILY_LIMIT      Gradings per day for the whole site. Default 300.
- GRADEIT_RUNS             2 = grade twice and average (default). 1 = grade once (half the cost).

GOOD TO KNOW
- Each grading costs API credit, about twice as much as before because of the double grading.
- A grading takes about 20-50 seconds. If it would go over the time limit, the user is asked
  to try with fewer photos.
- HEIC conversion loads a small free library (heic2any) from cdn.jsdelivr.net, only when needed.
- Saved grades (with small photo copies) are deleted automatically after 1 year.
  The free database plan holds a few thousand grades.

GOOGLE AND LINK PREVIEWS
- The website address is set at the top of index.html, in the block marked "WEBSITE ADDRESS"
  (3 lines: canonical, og:url, og:image). Replace https://YOUR-DOMAIN.com with your real address.
- /robots.txt and /sitemap.xml are made by api/seo.js (see vercel.json). They read the address from the
  canonical line; until it is changed they use the address the site is opened at.
- The sitemap lists only / and /privacy.

DAY / DARK MODE
- theme.js adds the sun/moon button next to the flags on every page. With no choice made, the site
  follows the computer's own setting. The choice is kept on the device (localStorage "gradeit-theme").

TERMS OF USE
- terms.html (served at /terms) in 7 languages: grades are estimates, not guarantees; seller duties;
  limits of liability; Greek law. Who runs GradeIt and the contact e-mail are set at the top of
  terms.html (OWNER). Have the text checked by a lawyer.
- Linked under the Analyse button, on the check page and on the privacy page, and listed in the sitemap.

TRUST FEATURES (for buyers)
- Owner code: when selling, the page shows a random 4-letter code. If the seller photographs it on
  paper next to the item, the check page shows "Photo with GradeIt's code" and that photo, as proof
  the seller had the item. (Needs the database.)
- "Seller says": test results on the check page are marked as the seller's own answers.
- Buyer re-check: on the check page, a buyer who received the item uploads up to 6 photos and
  api/compare.js asks Claude whether it is the same item and whether the condition matches the grade.
  Buyer photos are not kept. Limit: GRADEIT_COMPARE_LIMIT_PER_HOUR (default 6 per visitor per hour);
  comparisons also count towards GRADEIT_DAILY_LIMIT. Each comparison is one AI call.

MARKET PRICE ESTIMATE
- Right after grading, the price search starts by itself (api/price.js), so the price is ready when
  the seller scrolls to it. "Search again" runs it again. Claude uses web search (up to 3 searches) to find similar items on Vinted, eBay, Facebook Marketplace,
  shops and price guides, then suggests a price range, a listing price and a quick-sale price, with links.
- Only the product details and grade are sent (no photos). The visitor's country comes from Vercel's
  x-vercel-ip-country header, so prices are in the local currency.
- Cost: web search is about $10 per 1,000 searches, so roughly $0.05-0.10 per estimate with the AI's work.
- Saved prices: with the database on, the same item + similar grade + country is answered instantly
  from a saved copy for 24 hours (no AI cost, does not count towards the limits).
- Limits: GRADEIT_PRICE_LIMIT_PER_HOUR (default 12 per visitor per hour) and
  GRADEIT_PRICE_DAILY_LIMIT (default 300 per day for the whole site).
- Web search must be allowed for your Anthropic account (console.anthropic.com > Settings).
  If it is off, the page shows an error saying so.
