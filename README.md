# Atlas26 Study

A browser application for learning and practicing the Atlas26 26-segment biventricular parcellation scheme: a teaching page, a short practice with immediate feedback, and a test in which the reader names the segment at marked locations on short-axis and long-axis images.

The site is made of static files. The application's own requests (starting a test, saving answers, submitting, scoring) are answered inside the browser; the only network requests are for the site's static files. An attempt, with the display name, the answers and the comments, is kept in the browser's local storage and stays there until the visitor clears the site's data. Scoring runs in the browser.

## Content

The application reads everything it shows from `public/content/`:

| Path | What it holds |
|---|---|
| `content.json` | index: what the content is (`release`) and which optional parts exist |
| `set/set.json`, `set/images/` | the test set and its images |
| `set/private/reference_key.json` | reference labels, reduced to the fields used for scoring |
| `set/overlay/` | segment contours shown in the review, one file per image |
| `practice/` | practice set, images, reference labels and contours |
| `teaching/` | teaching pages: `bundle.json` with `cases/` (text and images) and `models/` (3D surface models) |

Because scoring runs in the browser, the reference labels are part of the site. Use this application only with content that may be public.

The content in this repository is the Atlas26 study material: teaching pages with two CT cases and their 3D surface models, a practice set on those cases, and a test set of one CT case and one cardiac MR case with 30 marked targets. The images and models are derived from clinical examinations.

`scripts/gen-demo-content.mjs OUT_DIR` writes a synthetic content folder (ellipses and a 3D model drawn by formula, arbitrary labels) for the tests and for trying the application without the study material.

## Commands

```
npm ci             # installs exactly the versions in package-lock.json
npm run dev        # local development
npm test           # tests of the in-browser backend, on synthetic content
npm run build      # content check, type check and production build into dist/
```

## Layout

- `src/static/` answers the application's `/api/` requests inside the browser (`backend.ts`) and installs that before the application starts (`install.ts`, `main.ts`).
- `src/study/` is the Study application. The rest of `src/` is the 3D model viewer it uses; the build also publishes that viewer on its own under `/viewer/`.
- `scripts/` holds the build check of the content folder and the generator of the synthetic content used by the tests.
