# Lemmahop

Build courses from your own study material or try the starter course about irises. Change the neighbor count, answer one question at a time and take a detour without losing your place.

## First launch

Open **My courses** to start locally. Choose **Connect Any** before creating courses if you want to sync them. Local courses stay on this device when you connect.

Linux and macOS desktop builds include Any v0.7.3. You can close Any Desktop when using a built-in account. Lemmahop starts its own Any process on loopback with an automatically chosen port, uses Any’s native API and stops its child processes on exit. Any handles replication through its configured network and peer discovery.

- **Sign in with Any** to add this computer as a separate device for the same account. Enter the recovery words only in the local app. The first sync requires access to a sync node or another synced device. If it takes a while, choose **Open my Any account** again. Select the same space you use on your other devices. This uses Any’s default derivation index 1 and supports one linked account.
- **Create a new identity** for an independent account and a new Lemmahop study space. Write down the recovery words privately. This account does not inherit your other identity’s spaces.
- **Connect through Any Desktop instead** to use an already running account without entering recovery words. Keep Desktop open. Find a running account or paste the full local URL from **Settings → API**. Reconnect if the address changes.

### Built-in Any recovery

Lemmahop checks its child process every two seconds and allows up to three automatic restarts per minute. A timeout or HTTP error alone does not trigger a restart. Open **Saved work → Any diagnostics** or select your workspace in Settings and choose **Any diagnostics**. The log keeps the last 100 events in memory. It includes process exits, restart attempts, selected error categories and failed request sizes. It excludes raw server output, request bodies and credentials.

Large course saves use several private settings entries to stay below Any’s 1 MB request limit. Lemmahop checks the pieces and the previous revision before publishing the new version. Update Lemmahop on every device before opening a split save. Older versions can still read ordinary snapshots. If you see **Local copy** after updating, open **Saved work → Retry sync** with the same account and space. Keep the local data until the save succeeds.

## Explore the forest

Under **My courses**, choose **Explore Sample**. The optional example covers the introduction and plausible reasoning lectures in twelve lessons. The examples and quizzes were adapted from captions. Some equations were missing, so the lessons use new worked examples. The course runs offline. The original transcripts are not included.

- Select lesson text or a formula and choose **Ask tutor** or press **Alt + Enter**. Only sending a question contacts your tutor. It receives the lesson title, selection, surrounding paragraph when available and up to three recent exchanges. Close the dialog to clear the conversation and return to your place.
- Choose **Full map** or press **F** to fill the app window. Use **← Course** or **Esc** to return to materials and assignments. Each course remembers your choice on this device.
- Use the path picker or arrows to travel between lectures. **All paths** shows branches and lets you search for a topic or landmark. **Resume** finds an unfinished lesson. Each path unlocks in order.
- Fly with **WASD** or drag the terrain. Zoom around the pointer with the wheel, pinch with two fingers or use **+** and **−**. **Fit** frames the current path. Zoom out further to see neighboring paths. Follow the dotted trails and select a path by name. With the map focused, use arrow keys and Enter to open lessons. **Space** returns to the next unfinished lesson.
- Each path takes its shape from the path and lesson names. When writing a lesson, the tutor can combine shapes and characters into a visual memory cue. The app draws it locally. Missing or invalid drawings fall back to preset landmarks.
- Open **Scenery → Illustrate landmarks** to suggest an idea, draw one landmark or redraw a path. Each draw sends the selected titles, opening excerpts, existing cues and your idea to the tutor. Preview the result and check which drawings to keep. **Reuse a drawing** works offline across courses in the current library. It includes the last 50 replaced custom drawings per course. **Restore original** clears a manual override.
- Correct answers bring color back to a landmark. Open **Why?** for the reasoning. **Scenery** lets you replace a single illustration or change the entire path’s biome. Choose woodland, alpine, marsh or autumn. Automatic uses the tutor’s suggestion or a location-based default.
- **Fly with Pip** offers up to five recall questions from completed lessons. Try to answer before opening each letter. **Got it** schedules another review based on recent successes and misses, up to 90 days. **Review tomorrow** schedules a retry. **Later** hides today's invitation on this device.

### How the map grows

[The PixiJS camera](world.js) renders a moving window over a grid. Each path gets a free cell near its parent, or near the preceding path if there is no parent. This uses the order in which you added the paths. Appending a path preserves earlier positions. Keep the existing path order if editing course files manually.

[The terrain generator](ui/woodland.js) samples elevation in world coordinates. It uses that height field to shade the ground and place rocky peaks. Neighboring biomes blend near their shared borders. The result is a 2D map with illustrated relief. Only visible chunks and a small cache of recent textures stay loaded. WebGL is preferred and Pixi can also render to Canvas.

### Forest format v1

The [course index](examples/sample/course.json) lists paths in order. Each [path file](examples/sample/bayes.json) contains a title, an introduction, an optional `biome`, a landmark, an animal, an optional connection by topic name and up to six lessons. The map uses each lesson heading as its label. Each lesson specifies an illustration, teaching text, a worked example, three choices, a zero-based answer index, a hint, an explanation and a recall pair.

[The tutor prompt and compiler](ui/author.js) define the field limits and allowed assets. The planner receives up to 80 recent topic names. The compiler checks duplicates against the full outline. You can choose an older parent in the preview. The app assigns IDs and coordinates and draws the scene locally. Keep bundled path IDs and lesson order stable because progress refers to them.

When connected, Lemmahop stores generated paths, branch links, biome and scenery overrides, started and completed topics and review dates in the account's private Any space settings. Bundled paths use references, so both devices need a compatible app version. The last viewed path, lighting and motion preferences stay on the device. Zoom resets when you switch paths. The map uses a single versioned snapshot. If two devices edit it at once, you may need to choose which copy to keep.

### System keyring

On macOS, unlock your login keychain and allow Lemmahop to save or read its sign-in when prompted.

On Linux, use an unlocked Secret Service provider in your desktop session. GNOME Keyring and KWallet with Secret Service integration are supported through the Rust keyring crate. On NixOS you can enable GNOME Keyring with `services.gnome.gnome-keyring.enable = true;` if you do not already have a provider. The development shell supplies the test tools. It does not configure your login session.

New identities and linked accounts run in [Any managed mode](https://github.com/anyproto/any/blob/v0.7.3/docs/02-server.md#modes). Lemmahop stores recovery words in the system keyring and signs in to its own server on startup. If the keyring is unavailable, unlock it and retry. There is no plaintext fallback for new accounts. If the entry was lost, use **Restore sign-in** in the workspace picker with your backed-up recovery words.

**Existing standalone users** can continue opening the old wallet. To migrate, back up your recovery words, open the workspace picker and choose **Protect … with keyring**. Confirm with the same account’s recovery words. This restarts Any and may register a new device. Lemmahop checks the account ID and reopens the space list from the saved credential before removing the old unencrypted `wallet.key`. This does not erase backups of that file. A wrong phrase cannot replace the original account.

Any remains in developer preview. Keep independent backups. The keyring protects credentials, while the device key, account ID, local database and app caches remain on disk. Built-in account data lives under `~/.local/share/lemmahop/any-linked` and `~/.local/share/lemmahop/any`. Feedback capture is disabled while entering or viewing recovery words. Protect local access to your computer, including loopback services. All members of a shared space can read its notes, images and course material.

## Courses

Choose **New course** and type a goal such as “Build a small language model from scratch”. The title is optional. Set experience, time per day, deadline and source preference under **Experience, deadline and study time**. Use **Set a goal** or **Edit goal** on an existing map. **Plan from goal** works without files when you allow tutor knowledge.

**Study plan** offers **Check my level** and **Practice only**. A miss reveals the explanation. Press 1, 2 or 3 for a quiz answer. The daily plan assumes five minutes per activity. Readiness counts completed topics with a successful recent result and a future review. It cannot predict an exam grade. Correct lessons earn 10 XP and recalls earn 5 XP once each per topic per day.

**Add source** imports material. You can add a lecture now and more slides or articles later. Each import goes into **Input material**. Older imports appear there too. The starter course includes two offline lessons.

Choose **Import and build lessons** to let your selected tutor plan, write and check lessons in the background. Each flagged path gets one automatic rewrite and another check. You can study finished paths while the rest are being written. The course saves automatically when all paths are ready. Any remaining concerns appear on the map. This can use many tutor requests. Close the app to stop processing until next launch. **Save only** stores the material without sending it to the tutor.

For manual control or debugging, follow these steps.

1. Choose **Save only**, open the source and expand **Advanced · Review each step**.
2. Check the tutor shown on screen. **Tutor settings** lets you change it. **Plan new lessons** sends the source and earlier topic names to that tutor. **Plan all sources** compares excerpts in a separate request and processes pending sources in course order. The tutor also receives goal settings and names of practiced or weak topics across this workspace. Concepts match by normalized name, so synonyms can stay separate and ambiguous names can match. When a long transcript fits the request budget, the tutor receives numbered passages in full. Larger inputs use section summaries and show a coverage warning. Each request can cost money or count against your subscription.
3. A separate reviewer checks the outline against the source. Read any suggestions. **Refine and review again** sends them to the planner for another pass. **Write lessons** requests each path separately with the source, assigned concepts, reviewer suggestions and earlier topic names. Independent requests can overlap. Paths appear in outline order. Each path holds up to six concepts. Choose **Study** as each path appears. With automatic review on, each path appears after its checks. Completed draft paths appear on the map even during background writing. Draft quiz passes stay on this device across restarts. Changed lessons need a fresh attempt. Choose **Saved work → Review → Add to map** to sync the course and its quiz credit. Choose **Keep writing in background** to study ready paths on the forest map or add sources. Paths marked **Draft** join the saved course and daily review only after you choose **Add to map**. Close the library to see a finished draft. Keep the course open. Select the progress button in the header to return. **Pause** lets requests already in flight finish. Reopen a paused draft with the same selection and tutor. Intermediate replies stay in IndexedDB on this device until acceptance or **Discard draft**. No requests run while the app is closed. Planning, review and writing each use a fresh request to the configured tutor.
4. **Review finished lessons** requests one review per path. You can rewrite a flagged path and inspect the new preview. Expand a title to check the explanation, example and quiz. Check **Connect to**. Pick a different topic or a separate path if needed.
5. Choose **Add to map** to save all paths together. Each path has its own quizzes. A correct answer unlocks the next lesson on that path. Adding a path keeps earlier lessons and progress intact. A checkmark marks completed topics.

To detach a source, choose **Input material → Remove → Remove from course**. Finish or cancel jobs using it first. Generated lessons and original files or Any pages stay intact. Use **Add existing** for sources still in the library. You may need to import folder excerpts again.

### Background jobs and interrupted connections

In advanced mode, choose **Plan in background** for a source or **Write in background** after reviewing the outline. You can switch courses and queue more work. Open the pending or ready count in the header to see **Saved work**. Review the results before adding lessons to the map.

- **Tutor settings → Parallel tutor requests** sets a shared limit from 1 to 8. The default is 2. Try 1 on a slow connection or if you hit rate limits. Independent summaries and paths can overlap. Steps that depend on earlier results still run in order.
- Jobs run while Lemmahop is open. Reopen it in the same workspace to resume interrupted work. Keep the same tutor and model. The queue stores source snapshots, pending questions and attachments locally in IndexedDB. It does not store API keys. A request may have reached the provider before a disconnect. Retrying it can use more quota. Cancelling cannot recall an already sent request.
- Temporary failures trigger retries with increasing delays. Check **Saved work** for errors and **Retry now**. Delayed answers appear there as text and do not change your score. Failed note uploads retry separately. Any handles replication between devices.
- **Tutor settings → Offline tutor** can send prompts and images to an OpenAI-compatible server running on this device when the main tutor is unreachable. Enter its loopback chat URL and an installed model. This is optional. Lemmahop does not forward the cloud key to the local model.


Choose **Grow a branch** from a lesson or study session to explore a question without importing anything. You can type a question or use your studio draft. The tutor receives the question, lesson text and existing topic names. These paths can go beyond the course material. Check the preview and verify unfamiliar claims. The tutor chooses a landmark and animal from built-in illustrations. Lemmahop saves both choices with the path.

Each source can generate a sequence of connected paths. To revisit the original, open **Input material**. To reuse an unassigned page, choose **Add existing**. Deleting a course removes its map and keeps its source pages and notes. Lemmahop stores generated lessons and progress in private per-space settings. The course index allows 8 MB per workspace before compression. Browser storage and Any quotas can limit this further. Update all clients before syncing large courses. **Create shared concept page** publishes a copy of the explanation and prerequisites as an Any Markdown page. Changes to that page stay separate from the lesson. Other space members can read the original pages.

Open the settings gear and choose the space name to switch accounts or go back to local storage. Browser and local demo libraries stay on this device. Connecting later does not migrate them.

- Select up to 100 text or caption files together. Numbered lectures sort numerically. Matching TXT and VTT or SRT files with the same base name are paired after checking phrase overlap. The text copy supplies the words and the captions supply approximate timestamps. Switch between previews to edit or remove files. Each saved file becomes a separate source. Choose which ones to send to the tutor.
- Paste text or load a UTF-8 text file, Markdown, SRT, VTT or YouTube JSON3 captions.
- Desktop uses pdftotext for text-based PDFs and public HTTPS pages via Python. Scans require separate OCR. Dynamic sites may need copy and paste.
- YouTube uses yt-dlp for English or German captions. If no captions exist, it can transcribe the audio. Availability depends on YouTube access.
- For local audio, video or YouTube transcription, set `WHISPER_MODEL` to an absolute path to a multilingual whisper.cpp GGML model before starting Lemmahop. FFmpeg and whisper-cli run locally. Models are not bundled.

The library stores up to 1 MB of extracted text per page. Optional pdftoppm previews cover up to 60 pages and 1.5 MB of encoded thumbnails per PDF. Opt in to save them in private progress. Link a YouTube URL to a transcript for click-to-load playback. A timestamped lesson can start at its cited passage. Playback contacts YouTube and depends on embedding permissions. Any pages use the Markdown editor and the description “Lemmahop course material”. The library lists the latest 100 matching pages.

### Import a university course

For HTML readings, use **Import course folder**. Lemmahop extracts text locally and skips scripts, styles, navigation and footers. It keeps image descriptions. The separate **Learn from a folder** tool samples source code, which can include HTML markup.

Choose **My courses → Import course folder** and select the top-level directory. Lemmahop groups materials by filename and location. Expand **Review file types** to correct or exclude files. **Import course** creates a single course. Lesson generation starts automatically for readable course sources. Uncheck **Build and check lessons in the background** to import only. You can later open **Transcripts**, **Slides** or **Readings** to build from a group.

- Matching caption and text transcripts are combined when the content agrees. A readable PDF deck takes precedence over its matching HTML deck. HTML is converted to text without running its scripts. The importer skips media, styles, fonts and other web assets. Image-only PDFs need OCR outside Lemmahop.
- Exercise PDFs and notebook parts with matching numbers appear together in **Assignments**. The original files and shared CSV datasets stay on this device. Review detected dates before relying on them.
- Turn on **Ask the tutor to sort files and find deadlines** to send PDF and notebook paths and excerpts to the selected provider. Manual file choices take precedence. CSV contents stay local. Without that option the folder is sorted locally.
- Course text and assignment metadata save with course progress, including Any sync when connected. Each source can have up to 1 MB of extracted text. The course catalog has an 8 MB total limit. For large imports, exclude unnecessary files. Importing again creates a new course.

### Learn from a folder

Choose **My courses → Learn from a folder** and select a local folder or Git checkout. Expand the file list to change the selection. Check **Review exact excerpts** before sending any material. For example, try “I know Rust. Help me follow a request from the desktop UI to storage.” The tutor suggests up to four courses. Answer one follow-up at a time or select courses right away.

**Create & start writing** stores course goals and the chosen excerpts with course progress, including Any sync when connected. The tutor builds each selected course in the background. With advanced review enabled, review the first draft, then choose **Add to map & write next course**. If you stop, the other courses still have their sources under **My courses**. This is a snapshot. Later file edits do not update it.

The scanner reads UTF-8 files (up to 64 KiB each), the first four text pages of PDFs up to 15 MB, and Markdown, raw and code cells of notebooks up to 5 MB. It never runs project code. It ranks up to 350 readable files using documentation, entry points and local imports. It preselects up to 30. You can choose up to 50. Long files are sampled to fit the tutor request. An excerpt can omit important behavior.

Hidden files, common dependency and build folders, and likely credentials are filtered locally. This is not a full secret scan. The folder picker can include untracked and Git-ignored files. Check paths and text, especially for private repositories. Discovery sends selected excerpts, relative paths and recent refinement history to your configured tutor. Only use material you may share with that provider.

## Adaptive tutoring and review

Open **How I learn** in a lesson. Pick examples, notation, a visual comparison or a challenge. **Explain another way** sends the lesson and concept context to your configured tutor. **Study plan → What to revisit** shows topics with evidence. A correct retry right after a mistake leaves that topic in review. Success in a different context, on another day or in delayed recall can clear it.

Preferences and recent evidence stay in the course progress for this workspace. The app combines matching concept names across courses. Tutor calls may include recent results, preferred explanations, prerequisite names, deadlines and possible errors inferred from quiz choices or tutor feedback. Treat these inferences as suggestions. Deleting the course removes its contribution to the index. Existing generated materials and previously saved device drafts remain separate.

In a course outline, enable **Check lessons and fix flagged paths once** for a separate review of each path against source excerpts. A flagged path gets one rewrite and another review. The preview keeps both reviews visible. This adds one to three requests per path. You still decide what to add to the map.

In the preview, expand **Try a simulated learner**. Choose a lesson and one profile or all five. Each profile uses four fresh requests to the configured provider for an initial answer, teaching, unaided retry and evaluation. The learner sees the choices without a key. The evaluator sees the key. Simulations leave study history unchanged. Requests can cost money or count toward usage limits. Multiple roles may use the same underlying model and share its blind spots.

See the [Sample teaching audit](validation/Sample-audit.md). For a live run with your logged-in Codex CLI, use `pnpm test:learners 3` for the confident mistake case or `pnpm test:learners` for all five. This sends the bundled probability lesson and simulated responses. The command exits unsuccessfully if the evaluator flags a case or the provider fails. Regular `pnpm test` replays recorded responses offline.

## Validate a course privately

Run `pnpm validate:course /path/to/transcripts --expect 28` with numbered files such as `01 Intro.en.txt` and `01 Intro.en.vtt`. This offline command uses the application importer and request builder. It checks lecture numbers, pairing, residual caption markup, request size and whether all normalized passages reach the final prompt. It substitutes earlier filenames for the unknown topic names. It stops before sending any prompts. A missing lecture or a request that needs summarization fails the check. The report can contain filenames and validation messages. Keep it private.

To check actual tutor output, add `--replies /path/to/replies --probes validation/sample.json`. For lecture 1 supply the selected outline as `01-plan.json`, the reviewer reply as `01-review.json` and the path replies as `01-1.json`, `01-2.json` and so on. Repeat with prefix `02` for lecture 2. The validator uses the production lesson compiler, builds the topic outline from accepted replies, checks evidence against numbered passages and reports missing visuals, reminders, quiz components and terminology. Use your own review questions for other courses. The Sample questions are provisional review criteria derived from the lecture topics. They stay outside the prompt.

**Review teaching quality separately.** Add `--reading` to the replay command to print a private reading packet in JSON. It includes the lesson text, reminders, diagrams, quiz prompts, recall questions and any review questions. It hides the answer options, solutions, hints and terminology checks. Validation issues go to stderr. Check the exit code before using a partial packet. For each question, ask a reviewer to answer using only the generated lesson and its stated prerequisites. Check motivation, symbols, mathematical correctness, the visual explanation, the worked example and whether the exercise transfers to a new case. A matching phrase verifies a source location. It cannot establish that the lesson explains it correctly. Without slides, check any gaps against the original recording.

## University assignments

Open a course and choose **Assignments → Import folder**. **Add files** works when the device has no folder picker. Select up to 150 files and 150 MB per batch. For example, `ml-exercises01.pdf` and `ml-exercise01.ipynb` form one assignment. `ml-exercise02-A4.ipynb` and `ml-exercise02-A5.ipynb` join exercise 2. CSV files are available to all assignments in this course. File names must be unique. Check the groups before saving.

- Lemmahop scans text on the first 12 PDF pages and Markdown or raw notebook cells locally. It recognizes common English and German submission labels and dates with a four-digit year. A date without a time stays date-only. Review every suggestion and its source. Scans without text, missing years, relative dates and ambiguous wording may require manual entry.
- Enable **Extract deadlines with the tutor** before import or choose **Check dates with tutor** in the preview. Each exercise sends up to 60 KB of PDF and notebook text to the selected tutor, even when the local scan finds no dates. Code cells, outputs and CSV data stay local. The tutor returns dates and quotes. Lemmahop checks each quote against the file and flags disagreements with recognizable dates. Review conflicting deadlines before saving. **Fill empty dates weekly** is optional and uses the first date as a starting point.
- Select a highlighted calendar day to filter the list. Open an exercise to change the deadline, take notes or mark it ready or submitted. The app does not submit coursework. Use the university portal for that.
- **View original** opens a local copy. Notebook previews render Markdown, math, code, text output and PNGs. Active content is disabled. Choose **Open working copy** to edit Python and Markdown notebooks within the practice lab limits below. Opt in to include the course CSVs under their original filenames in the offline kernel. Code runs only when you request it. Notebook export preserves existing cell IDs and metadata. It clears stale outputs in edited cells. Download the original for a byte-for-byte copy.
- In an Any workspace, dates, filenames, status, notes and edited notebooks save with private course progress. Original file bytes stay in IndexedDB on the importing device. Reimport the same files on another device to reconnect them. Keep independent copies of your materials. A folder import takes a snapshot and does not watch the folder for changes.

## Python practice notebooks

Open **Machine learning → Iris Garden → Experiment · Python notebook**. Run the first two Python cells in order. Change the flower measurements and predict the result before you run them again. The last cell lets you implement a classifier and check it with assertions.

- **Run** or **Shift + Enter** executes one cell. The first run starts bundled [Pyodide](https://pyodide.org/) in a dedicated worker inside a sandboxed frame. No Python installation or Jupyter server is needed. **Reset Python** stops the worker. A cell times out after 30 seconds, or 90 seconds in scientific mode.
- **Generate practice with tutor** shows the destination before sending the lesson title, text and question. It creates a separate notebook. Check the code before running it. Imported and generated cells never run automatically.
- **Import** reads Python and Markdown source from Jupyter v4 `.ipynb` files up to 5 MB. **Export .ipynb** saves source with fresh cell IDs. The desktop app creates a new file in Downloads. The browser uses its own download settings. Outputs, widgets, attachments and custom metadata are omitted. Keep original files if you need them.
- Notebook edits save with the course and count toward its workspace quota. Avoid storing secrets in cells. Variables and outputs stay in memory until you reset, switch notebooks or close the lab. Running cells does not award quiz credit.

This editor supports Python's standard library, text output and math in Markdown cells. Other Markdown is shown as plain text. Run `pnpm python:science` before development or packaging to download and verify pinned wheels for NumPy, SciPy, pandas, Matplotlib and scikit-learn. Enable **Scientific Python** in the notebook to load them offline and display the last plot as a PNG. Switching modes resets the kernel. Jupyter magics, interactive widgets and stdin remain unsupported. Each notebook holds up to 60 cells and 64 KB of serialized source. The UI build copies the pinned runtime and includes its license and source links in `ui/build/THIRD_PARTY.txt`.

## Study studio

Choose **Study studio** for the Iris lesson, or open **Read original → Discuss this page or selection**. Select a passage first to focus the tutor. A turn uses at most the first 10,000 characters of the selection or page. The exercise works one question at a time. Open **Topic map** to ask the tutor for topics, or explore the built-in Iris questions. Use **Select** on the board and **Link selected object** to make a topic return to the same landmark.

- In **Settings**, select voice and tutor independently. Enter full endpoints including the route. API keys stay in memory by default. In the native app, **Save key** stores a credential for the exact endpoint and task in the OS keyring. **Use saved key** selects it and **Forget key** deletes it. Credentials are shared by workspaces under this OS login. The web version uses session-only keys. Models and URLs persist locally. Never put credentials in the URL.
- Tap **Record** and **Stop**, or hold **V** outside a text field. Stopping sends the recording to the selected speech provider. **Discard** cancels before transcription. Recordings stop after four minutes. Linux defaults to parec through PulseAudio or PipeWire. Uncheck the Linux option to use WebKit if supported. Browsers require HTTPS or localhost and microphone permission.
- Check the editable transcript, write in the same box or add a photo. Dollar-delimited math uses KaTeX. The tutor receives up to five recent pass or fail results for a tracked lesson. **Check answer** sends the current explanation, attached photo, exercise context and recent turns to the tutor. **Dig deeper** and **Experiment** offer a detour with a return button. The graph supports Gaussian density, linear and quadratic functions. The tutor selects a graph and suggests an exercise. Model output never runs as app code.
- **Include visible board** adds the viewport PNG and up to 400 timestamped pointer samples from the most recent recording. **Polish sketch** always shares the visible board, then previews a separate vector drawing that you can accept or discard. Remove a photo before sharing the board. The tutor can point to a spot on a screenshot. There is no live shared cursor session or word-level speech alignment.
- **Review** opens the earliest scheduled question for this topic, even if early. Correct answers advance through 1, 3, 7, 14 and 30 days. Misses return after ten minutes. Only explicit tutor grades count. The last 16 cards live in private lesson progress. The tutor can make mistakes.
- Editable Upmade boards live in IndexedDB per workspace. **Save board to course** snapshots the entire board in private progress. **Load saved copy** imports the saved objects. The board does not stream edits between devices. Topic links are device-local. Use **Save sketch to notes** for a normal PNG attachment, or save the transcript, reply or photo to the existing field notes. Any space members can see these notes. Save important work before changing topics. Conversations and unsaved drafts are in memory.

### Voice providers

| Setting | Configuration |
| --- | --- |
| On device | Desktop uses whisper-cli with WHISPER_MODEL or the downloaded multilingual Tiny model. The iOS target uses whisper-rs with a cached model context. Download checks the upstream model checksum. |
| whisper.cpp server | Default is http://127.0.0.1:8080/inference. Use the actual path and port on your server. |
| OpenAI compatible | Multipart WAV file, model and response_format=json. Supply a full URL ending in /v1/audio/transcriptions or your provider's equivalent. |
| OpenRouter | Uses the [speech API](https://openrouter.ai/docs/guides/overview/multimodal/speech-to-text) with base64 WAV. Enter your key in the speech field. Tutor calls use a separate key field. Both may incur charges. |

To use a laptop server on iPad, keep whisper-server on laptop loopback, restrict access to your devices in Tailscale, and use [Tailscale Serve](https://tailscale.com/kb/1312/serve) on the laptop. For example, run `tailscale serve http://127.0.0.1:8080` and append `/inference` to the HTTPS address it prints. Check that the proxy exposes only the intended service. The iPad's localhost refers to the iPad. Browser requests also require CORS on the service. No network service is started by Lemmahop.

Audio is 16 kHz mono. Desktop whisper-cli uses a temporary WAV and text file removed after the process returns. No audio is stored in Any. Remote providers may log submissions. System speech synthesis may use a network voice.

### Tutor providers

Open **⚙ → Tutor settings** from any course or the course list. On desktop choose **ChatGPT · Codex CLI**. Settings show the email when the CLI reports it. Use **Refresh account and models** after switching accounts. Choose a Codex model, a Claude alias, or enter a custom model ID. **CLI default** leaves the model flag unset. The choice applies to new tutor requests, including planning and deadline extraction. Check the account before using **Sign in with ChatGPT**, which launches the official `codex login` browser flow and changes the desktop CLI login. Lemmahop never imports OAuth tokens. Codex uses ephemeral read-only exec in a temporary directory, with user config ignored. Claude Code uses the installed signed-in `claude -p` with tools disabled and supports text here. Availability, limits and billing follow your CLI account and provider terms. Neither CLI supplies the transcription service. Use a vision-capable model for photos or sketches.

Browser and iPad users can choose OpenRouter or an OpenAI-compatible chat completions endpoint. The desktop CLI, Any server launcher, media import tools and GitHub CLI are desktop features. The iOS target requires macOS, Xcode, CMake, Rust iOS targets and Tauri iOS project generation and signing. Run `pnpm ios:init` then `pnpm ios:dev` or `pnpm ios:build` after installing the frontend dependencies. Native iPad capture and local inference are experimental and have not yet been device-tested.

## Reading and input

The dot on the settings gear shows sync status. Open the gear for details. Choose JetBrains Dark, Darcula or IntelliJ Light under the settings gear. The choice stays on this device. The interface respects reduced motion. Tab, Shift+Tab, Enter and Space work with standard controls. Press **?** or choose **Keyboard shortcuts** under the gear. Outside text fields, use 1 and 2 for answers, K then arrow keys for the slider, N for notes, D for Dig deeper, L for library and T for theme. Escape leaves an input. Touch and pen users can tap controls and use system handwriting input where supported.

## How the Iris lab saves work

- When connected, Lemmahop stores the lesson step, score, retry state and neighbor count in the account-private [Any per-space settings](https://github.com/anyproto/any/blob/v0.7.3/docs/03-api.md#per-space-settings-account-private) under `lemmahopIrisV1`. A separate key `lemmahopIrisNoteV1` points to the note. Progress alone creates no visible page.
- New native Any pages appear under **Outline → Lemmahop → course**, grouped into **Sources**, **Concepts** and **Notes** as needed. Any can also show these pages in **Recent**. After the first successful sync on each connection, Lemmahop checks for unfiled pages you created in older versions. It uses saved course links and the Iris note ID. Older tagged imports without a course go under **Unsorted**. It skips pages already in collections and keeps the original page IDs and contents. In shared spaces, members can see the folder names, including course titles. You can also run **Input material → Organize unfiled pages in Any** for one course. Private course data, including bulk folder excerpts and map drawings, stays in account settings.
- The first note or attachment creates **Iris lab · Field notes**, an ordinary Any page in the selected space. All space members can read it. Use a private space for personal work. The editor uses Any Markdown. Stick to Markdown-compatible blocks when editing the same page in Any.
- Paste a photo into the notes field or choose an image. Lemmahop converts it to PNG (up to 1800 pixels on the longest edge and 6 MiB), attaches it to the page and inserts a [native Any file link](https://github.com/anyproto/any/blob/v0.7.3/docs/19-links.md). Removing the link does not delete the file. The editor previews up to 20 of its attached PNGs. Field notes preview LaTeX as you type. Use `$...$` for inline math and `$$...$$` for a separate line. The original text stays editable.
- Drafts are cached locally per account and space. Saves run after a short pause. Lemmahop checks for changes on focus and every 20 seconds while visible. Independent changes merge when a common base is available. If an external update conflicts with a local draft, copy anything you want to keep before choosing one version. Avoid editing simultaneously on disconnected devices. “Saved in Any” means the local Any server accepted the update. Network replication is handled by Any.
- The browser and local demo use device storage only, including IndexedDB for images. Previous local notes remain in the local demo. Connecting does not upload those notes or previous review snapshots.

## NixOS

With direnv, run `direnv allow` once after reviewing the flake. Otherwise, from the checkout on x86_64-linux or aarch64-linux, with flakes enabled, run

    nix develop
    pnpm install --frozen-lockfile
    pnpm dev

The pinned shell includes Node.js, pnpm, Codex CLI, parec, Rust, cargo-tauri, GTK 3, WebKitGTK 4.1, Chromium, Python Playwright, GitHub CLI and Any v0.7.3 (CLI and server, without the optional embedding libraries). No Any account is needed to run the lesson. Enter the shell in each terminal used for the lab below. If your Nix Git backend cannot read this SHA-256 repository, use `nix develop "path:$PWD"` from a clean checkout.

Run these commands from the repository root in the dev shell.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Launch Tauri in development mode |
| `pnpm build` | Compile the release app with Tauri |
| `pnpm tauri info` | Run a Tauri CLI command through the installed cargo-tauri |
| `pnpm build:ui` | Bundle only the browser assets |
| `pnpm test` | Build the frontend and run the Rust and browser tests |

## Try it in a browser

Run from the repo root and visit http://127.0.0.1:8081

    pnpm install --frozen-lockfile
    pnpm build:ui
    python3 -m http.server 8081 --bind 127.0.0.1 --directory ui

Progress and notes live in localStorage. Run `python3 smoke.py` with Python Playwright and Chromium installed to exercise phone, tablet and desktop widths.

## Any lab and desktop shell

On macOS, run `pnpm dev` or `pnpm build` as usual. The first build downloads the official Any v0.7.3 archive for the Rust target (Apple Silicon or Intel), checks the archive and executable against pinned SHA-256 hashes, and caches the executable in Cargo’s build directory. The compiled app embeds it. For offline builds, point `LEMMAHOP_ANY_BIN` at the matching unmodified `any` executable from the [release](https://github.com/anyproto/any/releases/tag/v0.7.3).

On Linux, the Nix shell provides the pinned executable at build time. For other native Linux build environments, set `LEMMAHOP_ANY_BIN` to the absolute path of a trusted [Any v0.7.3](https://github.com/anyproto/any/releases/tag/v0.7.3) executable or install it on PATH before compiling. The Linux app embeds that executable, including its platform-specific dynamic loader references. No runtime CLI installation is needed for Any on a compatible system. Mobile and Windows builds do not yet include a server.

On Linux or macOS, run `cargo test --manifest-path core/Cargo.toml --features bundled-any bundled_server_opens` to create and reopen a disposable account on the loopback fixture without touching saved credentials.

On Linux, to test managed sign-in, wallet migration and API credentials with a temporary home, private D-Bus session and GNOME Keyring, run `cargo test --manifest-path core/Cargo.toml --features bundled-any --test bundled`.

For the optional external-server lab use Any v0.7.3 on PATH. This developer preview can break data compatibility. Only use disposable data. Keep recovery phrases private. The supplied network fixture uses placeholder peers on loopback, disables discovery and embeddings and provides no remote backup. Expect connection warnings. Never point the lab at a real account.

From the repo root in a clean shell, start a separate local server. Keep this terminal open.

    export ANY_DATA_DIR="$(mktemp -d)"
    any init --config lab.yaml
    any run --config lab.yaml --addr 127.0.0.1:21461

From another terminal at the repo root, after LISTENING appears, create a lab space with curl and jq. Run the Rust integration test. The tests write a material page and create a disposable space for progress and attachment checks.

    export LEMMAHOP_SPACE=$(curl -fsS http://127.0.0.1:21461/v1/spaces \
      -H 'Content-Type: application/json' -d '{"name":"Lemmahop"}' | jq -er .id)
    cargo test --manifest-path core/Cargo.toml -- --ignored --nocapture

Install [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) and launch from that same second terminal.

    pnpm dev

Choose **Connect through Any Desktop instead** and connect to port 21461 and choose the lab space. Answer a question, type a note and attach a picture. Wait for “Saved in Any” and reopen the same space to check your work. Stop Any with Ctrl+C.

## Experiment boundaries

The Rust round trip and Chromium flow have been tested separately. The native shell still needs verification on a machine with WebKitGTK or another supported desktop. The lesson is hand-authored. Desktop app interoperability, real sync, mobile builds, agent generation and spaced repetition remain open. The next experiment is a declared collection for structured attempts, then a second client editing a shared note.

## Debug tutor replies

Open **Tutor settings → Prompt history** and enable recording before retrying. Search for a filename or phrase. **Issues only** shows flagged replies and failed attempts. Select an attempt to inspect or copy the prompt and raw text reply. For example, an outline with an overlong concept shows the path number, concept position and length. Check the retry before assuming a source was skipped.

Recording is off by default. History stays in memory for this workspace until reload, workspace change or **Clear**. The viewer keeps up to 400 attempts or 16 million characters. It captures the text Lemmahop sends through its tutor and the text it receives. It excludes attachments, connection credentials and provider-internal instructions. Prompts can include private material. Check copied text before sharing it.

## Send feedback

Run `gh auth status` in the shell and use `gh auth login` if needed. The desktop app uses your GitHub CLI login and needs repository contents and issues write access.

Press **Shift+B** outside text fields or click **Feedback**. Drag on the preview or focus it and use the arrow keys to position the cursor, Enter to start and finish an arrow, use Undo to remove the last arrow, then enter a title and optional details. Escape cancels. The bundled html2canvas 1.4.1 renders the app viewport locally and masks textareas. Rendering can differ from the actual screen. Review the image for sensitive details.

**Create GitHub issue** uploads the PNG to the feedback-images branch of lukas-mertens/lemmahop (created from main on first use), then files an issue linking the image. Images remain in Git history even if issue creation fails or the issue is deleted. This is a maintainer workflow. In a regular browser the button downloads the PNG and opens a prefilled issue draft. Drag the file into that draft before submitting.

The smoke test mocks the desktop command and the Rust test simulates GitHub. Neither sends a report.


### Tutor usage

The writing screen counts replies and tokens from planning through review. It updates after each reply. A new plan after restarting starts a new count. In advanced mode, choose **Plan in background** to work in another course while the outline is prepared. Select the job in the header to reopen it. Leave full map mode to see the header. The app must stay open. Pause takes effect between requests.

Expand the ring to see the latest request and run totals. The local o200k tokenizer estimates the source portion of the submitted prompt (including excerpts or summaries). The ring compares source and other prompt text with the context limit when available. Enter the limit for your model if the provider omits it. Without a limit the percentage refers to the prompt alone. This excludes hidden provider instructions and output. Cached input still occupies context. Cache reads and writes appear separately when reported. **Tutor settings** keeps totals by provider on this device across accounts and courses. Totals include successful tutor replies, including assignment checks. They exclude speech, failed requests and work outside Lemmahop. Partial totals mean some replies lacked usage data. Costs appear only when reported and are estimates, especially on subscriptions.

When Codex reports account limits, you can also see the percentage used and local reset times. These include work outside Lemmahop. Use **Refresh account and models** for an updated reading.
