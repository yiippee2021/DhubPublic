# D-HUB Group website

Source of **www.dhubgroup.in**, the website of D-HUB Project Management Consultancy and D-Future Hub LLP (Mira Road (East), Thane). It is a static HTML, CSS and JavaScript site with a few small PHP scripts. There is no build step.

A public, downloadable profile of the website and its tools is at `assets/docs/dhub-website-profile.pdf` (linked from every page footer as "Download Profile (PDF)").

## What the site contains

| Area | Files |
|---|---|
| Main pages | `index.html`, `services.html` (Housing Societies), `builders.html`, `fees.html`, `contact.html`, `privacy-policy.html`, `404.html` |
| Society Help Desk | `help-desk.html` (question form and resource cards) |
| Resources | `resources/faqs.html`, `checklists.html`, `sample-notices.html`, `redevelopment-gr-2026-faq.html` (50 Q&A in five languages), `resources/downloads/` (GR PDF and sample notices) |
| Maintenance Arrears Calculator | `help-desk/maintenance-arrears-calculator.html`, `help-desk/calculator.js` |
| NCD Geo-Tagging guide (six languages) | `help-desk/ncd-geo-tagging.html`, `assets/geotag/` (screenshots, QR codes) |
| Server scripts (PHP 8.0+) | `php/send-mail.php`, `send-helpdesk.php` (enquiry and help-desk forms), `faq-views.php` (page-view counters), `calculator-register.php` (contact step, currently off) |
| Shared assets | `css/style.css`, `js/script.js`, `assets/fonts/` (Outfit, Source Serif 4, Gulzar), `assets/vendor/` (SheetJS, jsPDF, jsPDF-AutoTable; licences in `LICENSES.txt`) |
| Profile PDF | `assets/docs/dhub-website-profile.pdf`; source in `docs/profile-source/` |

## Hosting and deployment

* Hosted on Hostinger (Apache, PHP 8.0 or later, `mbstring`, PDO MySQL).
* **Pushing to the `main` branch does not deploy the site.** Upload the files to `public_html` (File Manager or FTP) after each change.
* `.htaccess` redirects HTTP to HTTPS, sets caching for scripts, styles, images and fonts, and blocks `README.md`. `docs/` has its own `.htaccess` that blocks it.
* Cached assets are versioned by query string. When you change a file, raise its version in every page that loads it: `css/style.css?v=…`, `help-desk/calculator.js?v=…`, `js/script.js?v=…`.

## Maintenance Arrears Calculator

* Runs entirely in the browser. Amounts are held in whole paise (integers); interest is **simple interest only**, `principal × rate ÷ 12` each month, rounded half-up, where principal is the unpaid maintenance (opening balance plus that month's maintenance). Interest is never charged on interest.
* Excel export uses SheetJS; PDF export uses jsPDF with AutoTable (Latin text only, "Rs").
* A rate above 12% shows a warning, with reference to Rule 106C-12 of the Maharashtra Co-operative Societies Rules, 1961 (Chapter XI-B, inserted by the Amendment Rules, 2026; Notification dated 18 June 2026). **The date on which the rules came into force is UNVERIFIED in this repository; confirm it from the Gazette before relying on it.** The tool is a working aid, not a legal opinion.

### Contact step (currently switched off)

Two switches control it. Both are `false`, so the page opens straight to the figures and **nothing is saved**:

1. `CONTACT_STEP_ON` in `help-desk/calculator.js`
2. `DHUB_CONTACT_SAVING_ON` in `php/calculator-register.php`

To switch it on: create a MySQL database and user in hPanel, copy `php/config.sample.php` to `php/config.php` and fill in the three values (never commit `config.php`; `.gitignore` already excludes it, and `php/.htaccess` blocks web access to it), set **both** switches to `true`, raise the script version, and upload. The table is created automatically. **Update `privacy-policy.html` first**: it already describes contact saving, and it must match what the site actually does on the day.

## Page-view counters

`php/faq-views.php` keeps one text counter per page in `php/data/` (not committed). The pages show a starting figure (a display floor) plus actual views: FAQs 100, New GR 1,000, calculator 2,000, geo-tagging 1,000. The folder must be writable by PHP.

## Regenerating the profile PDF

`docs/profile-source/profile.html` is the source. With Node, Playwright and poppler-utils installed, run from the repository root:

```
node docs/profile-source/build-pdf.js
```

The screenshots in `docs/profile-source/shots/` are from December 2026. Retake them if the design changes.

## Working rules for this repository

* British spellings; public wording says **D-HUB** (never "GitHub").
* Keep the colour theme, fonts and alignment unchanged unless a change is asked for.
* Do not commit secrets, `php/config.php`, database dumps or personal data.
* Legal statements must cite the Act, Rule, GR or judgment precisely, with its date. Mark anything not checked against a primary source as **UNVERIFIED**.

## Known open items

* `privacy-policy.html` still describes saving of calculator contact details although the step is off.
* Commencement date of Rule 106C-12 is unverified (see above).
* The geo-tagging guide's translations should be read by native speakers; the iPhone link is the TestFlight link given on the official portal; the screenshots are from the Ministry's user manual edition for multi-state societies and federations.
* The claim that geo-tagging is compulsory for every society has not been verified; the guide says societies are "requested" to complete it.
* `assets/vendor/xlsx.full.min.js` is SheetJS 0.18.5, which has public advisories (relevant to reading untrusted files; the calculator only writes files).
