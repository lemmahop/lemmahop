# Research behind the design

These statements were checked against their sources in December 2026 by a second reader who tried to refute them. Many first drafts were corrected on the way. The effects are averages from other settings. Nobody has yet measured how much people learn with Lemmahop.

## Remembering

- **In the app:** Every lesson ends with answering from memory while the text is hidden. The daily session consists of questions, not of pages to read.\
  **Evidence:** On average, answering questions from memory, ideally followed by the correct answer, leads to better later test results than rereading the same material, by about a third of a standard deviation in classroom studies and most clearly for facts. [Yang, Luo, Vadillo, Yu, Shanks (2021)](https://gwern.net/doc/psychology/spaced-repetition/2021-yang.pdf)
- **In the app:** Recalls are spaced by the FSRS-6 memory model for a 90 % chance to remember. Each course can choose 85 % or 95 % instead. A deadline shows what you would still know on that day.\
  **Evidence:** Spreading reviews over days beats cramming on average, and in one large experiment with trivia facts the best gap before a single review grew from one to three days for a test a week later to three to four weeks for a test a year later, while shrinking as a share of the delay. [Cepeda, Vul, Rohrer, Wixted, Pashler (2008)](https://www.yorku.ca/ncepeda/publications/CVRWP2008.pdf)
- **In the app:** One correct recall per idea and day is enough. What you missed is asked once more at the end of the same session.\
  **Evidence:** If you will relearn the material in several later sessions, one correct recall per session is an efficient target, because the benefit of extra correct recalls in the first session shrinks over the relearning sessions. [Vaughn, Dunlosky, Rawson (2016)](https://pubmed.ncbi.nlm.nih.gov/27027887/)
- **In the app:** Recalls of a day are shuffled for variety. We do not claim that mixing unrelated courses teaches more.\
  **Evidence:** Mixing different kinds of maths problems, instead of practising one kind at a time, usually raises scores on later tests even when the kinds do not look alike, while mixing unrelated subjects made no reliable difference in one set of four lab experiments. [Rohrer, Dedrick, Hartwig, Cheung (2020)](https://files.eric.ed.gov/fulltext/ED595322.pdf)
- **In the app:** Each lesson carries three or four different questions for later weeks. The app prefers one you have not seen.\
  **Evidence:** In lab studies with tests up to two days later, practising an idea with different examples usually gave better results on new questions than repeating one question; in a classroom study, practice on the same multiple-choice questions improved those questions but not related ones. [Butowska-Buczyńska, Kliś, Zawadzka, Hanczakowski (2024)](https://pmc.ncbi.nlm.nih.gov/articles/PMC11536137/)

## Understanding

- **In the app:** Lessons open with a guess about exactly the thing they explain next. A wrong guess costs nothing.\
  **Evidence:** Guessing the answer to a question before a lesson improves later memory for that point (a medium effect in research overall, a small one in real classes), but on average does nothing for parts of the lesson that were not asked about. [St. Hilaire, Chan & Ahn (2024)](https://doi.org/10.3758/s13423-023-02353-8)
- **In the app:** New methods come with a worked example first, then a problem you solve alone.\
  **Evidence:** Beginners usually learn more with more help, such as worked examples, and people who already know the topic do better with less, but studies disagree on whether help that fades step by step beats help that stays the same. [Tetzlaff, Simonsmeier, Peters & Brod (2025)](https://d-nb.info/1398457086/34)
- **In the app:** Every wrong option and typical wrong number has its own explanation. You try again before the solution appears, and the reason is also shown when you are right.\
  **Evidence:** Explaining why an answer is wrong teaches more on average than only marking it wrong, and in small experiments on facts, trying again until right worked about as well as being shown the right answer after one try. [Van der Kleij, Feskens & Eggen (2015)](https://doi.org/10.3102/0034654314564881)
- **In the app:** Figures and sliders show the content. Scenery stays on the map and out of the lesson text.\
  **Evidence:** Interesting but irrelevant extras slightly reduce what people learn from a lesson, while graphics that show the content itself improve understanding of a text on average. [Cheng, Wu, Wang & Wang (2026)](https://link.springer.com/article/10.1007/s10648-025-10099-z)
- **In the app:** There is no setting for a preferred learning style. You can ask for a different explanation of a lesson at any time.\
  **Evidence:** Matching lessons to a learner's stated style, such as visual or verbal, has no dependable benefit: the latest meta-analysis found a small average gain in low-quality studies, and only about a quarter of results showed the pattern the theory needs. [Clinton-Lisell & Litzinger (2024)](https://doi.org/10.3389/fpsyg.2024.1428732)

- **In the app:** “Too easy” and “Too hard” change the lesson at once. Two right answers in a row are enough for the offer to jump ahead.\
  **Evidence:** The same finding again: help that beginners need holds back people who already know the topic. The other direction matters more, because leaving a beginner without help costs more than giving help to somebody who does not need it. That is why a miss on the hardest question leads back into the lesson. We found no study of these two buttons. [Tetzlaff, Simonsmeier, Peters & Brod (2025)](https://d-nb.info/1398457086/34)
- **In the app:** “Skip what I know” looks for the first lesson that is new to you, so you do not sit through explanations you no longer need.\
  **Evidence:** The same finding as for worked examples: people who already know a topic usually do better with less help. We found no study of this particular test. Its rules were only tried on simulated learners, see [placement](placement.md). [Tetzlaff, Simonsmeier, Peters & Brod (2025)](https://d-nb.info/1398457086/34)

## The AI tutor

- **In the app:** While a question is open, Pip gives hints and never the answer. The solution is one honest button away: “I don’t know”.\
  **Evidence:** In several randomised trials, learners who practised with a chat that gave finished answers did worse afterwards without it, but other trials found no loss or a gain. [Bastani, Bastani, Sungu, Ge, Kabakci, Mariman (2025)](https://doi.org/10.1073/pnas.2422633122)
- **In the app:** Pip addresses the mistake in your thought. If two hints fail, it works through a similar case.\
  **Evidence:** In one large school trial, a tutor that gave hints and held teacher-written solutions avoided the exam loss seen with an answer-giving chat but did not beat practice without AI, and in one chemistry tutor's logs, repeating a guiding question that had failed was followed by a correct answer less often than addressing the error. [Bastani, Bastani, Sungu, Ge, Kabakci, Mariman (2025)](https://doi.org/10.1073/pnas.2422633122)
- **In the app:** Only answers you give yourself change the memory estimate.\
  **Evidence:** Scores earned with AI help, and learners' own sense of progress, are unreliable guides to what they can do alone. [Bastani, Bastani, Sungu, Ge, Kabakci, Mariman (2025)](https://doi.org/10.1073/pnas.2422633122)
- **In the app:** The tutor compares your free answer with fixed key points and suggests a grade. You decide.\
  **Evidence:** LLM graders can come close to human graders on clearly right or wrong short answers but are much less accurate on partly correct ones, and a rubric or several graded examples often, though not always, improves agreement. [Gurin Schleifer, Ariely, Beigman Klebanov, Salman, Alexandron (2026)](https://arxiv.org/abs/2605.07647)
- **In the app:** A second model solves every new question without seeing the key. A format check looks for answers that stand out by length. Questions that stay in dispute are dropped.\
  **Evidence:** LLM-written multiple-choice questions can give the answer away, for example by making the correct option clearly the longest (11% of questions against 3% of official exam questions in one large test), and in two small studies a model checking questions found only 27% and 35% of the faults. [Gundam (2026)](https://doi.org/10.3352/jeehp.2026.23.36)
- **In the app:** At the end of a path you explain it to Lemma, a rabbit who knows nothing about it. The map says so in advance.\
  **Evidence:** In a meta-analysis of 39 studies, explaining to others helped learners who had studied expecting to teach but not those who had not, and the few trials with an LLM as the pupil are small and mixed. [Kobayashi (2024)](https://eric.ed.gov/?id=EJ1414484)

## Motivation

- **In the app:** The game elements show real knowledge: plants grow with memory, stones are answered questions. There are no coins.\
  **Evidence:** Adding game elements raises test performance a little on average, but in the main review 16 of the 19 comparisons involved competition or collaboration, and the three without it are too few to show whether solo learners benefit. [Sailer, M., & Homner, L. (2020)](https://opus.bibliothek.uni-augsburg.de/opus4/files/109056/109056.pdf)
- **In the app:** At the end of a path you can solve a case with few clues. What you learned is the way to win, and there is nothing else to collect.\
  **Evidence:** In experiments with one maths game for children, a version in which the maths was the way to play taught more than the same game with the maths between the levels; a later study with another game also found better learning, but no significant effect of motivation. Its authors explain the gain by attention. We found no study of cases like these. [Habgood & Ainsworth (2011)](https://nottingham-repository.worktribe.com/output/23577510/motivating-children-to-learn-effectively-exploring-the-value-of-intrinsic-integration-in-educational-games), [Cutting & Iacovides (2022)](https://eprints.whiterose.ac.uk/id/eprint/189921/)
- **In the app:** “I’m sure” is a bet in a recall. Being sure and wrong costs one more recall.\
  **Evidence:** Mistakes that people were sure about are corrected more often after they see the answer, also a week later, but of the mistakes that come back, those are the more likely ones. We found no study of a bet like this one. [Butler, Fazio & Marsh (2011)](https://pubmed.ncbi.nlm.nih.gov/21989771/)
- **In the app:** No leaderboards and no rivals.\
  **Evidence:** Competition between learners is linked to better test scores but not reliably to more motivation, and in one experiment with invented ranks people shown a low and falling rank felt less competent than people shown no ranking. [Pickal, A. J., Stadler, M., Sailer, M., Bai, S., Ninaus, M., Greiff, S., Becker, N., & Koch, M. (2026)](https://opus.bibliothek.uni-augsburg.de/opus4/files/127063/127063.pdf)
- **In the app:** No daily streak that can break.\
  **Evidence:** In online experiments, people shown a broken streak were less likely to continue than people shown an intact one, and a chance to repair it closed about two thirds of that gap, while a large school trial of weekly streak messages found no discouragement after a break. [Silverman, J., & Barasch, A. (2023)](https://udspace.udel.edu/bitstreams/7e3e3b64-8bf2-4527-ac93-94a160358165/download)
- **In the app:** You choose how many days a week you want to learn. The other days are free.\
  **Evidence:** In one four-week field experiment, people with a daily step goal and two emergency skips a week met their goal on more days than people with a strict seven-day or a five-day goal, and did better on the day after a miss. [Sharif, M. A., & Shu, S. B. (2021)](https://anderson-review.ucla.edu/wp-content/uploads/2021/03/Sharif-Shu_EmergencyReserveFailure_OBHDP2019.pdf)
- **In the app:** “What you know” shows the estimated chance to recall each idea instead of minutes or points.\
  **Evidence:** How much people feel they learned from a lesson is an unreliable guide to what they can do afterwards and can even point the wrong way, and two studies found similar overestimation when people studied with an AI assistant. [Deslauriers, McCarty, Miller, Callaghan & Kestin (2019)](https://doi.org/10.1073/pnas.1821936116)

## Limits

- **In the app:** We use FSRS-6 with its published default values, because it is simpler and tested against the reference implementation.\
  **Evidence:** As of December 2026, the newest FSRS version is FSRS-7, which has 34 parameters with published default values and tracks a slow and a fast memory stability, plus a difficulty value, for each item. [Open Spaced Repetition (2026)](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)
- **In the app:** Recalls are planned with FSRS and not with fixed intervals.\
  **Evidence:** On logged Anki reviews, FSRS predicts recall more accurately than SM-2, both with FSRS-7 default weights and with FSRS-6 limited to pass and fail grades, although SM-2 was never designed to predict recall. [Open Spaced Repetition (2026)](https://github.com/open-spaced-repetition/srs-benchmark)
- **In the app:** We call the planned dates a good estimate and do not claim that they are proven to teach more.\
  **Evidence:** Letting an algorithm choose reviews has improved memory in some trials, but we found no trial comparing FSRS with SM-2 on how much learners remember, and better prediction scores do not prove a memory benefit. [Shu, Balepur, Feng, Boyd-Graber (2024)](https://arxiv.org/abs/2402.12291)
