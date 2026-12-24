# Finding the starting point

The rules are in `app/placement.ts` and work without a tutor. The tutor only writes the questions.

- **Hard first.** Somebody who solves a question from the end of the course probably masters what it is built on. One question can decide about many lessons.
- **Easier after a miss.** The next question comes from at most 60 % of the way to the lowest missed one. After four misses in a row or eight questions the test ends.
- **Hard to guess.** Only numbers, gaps, orders and sorting tasks are used, never multiple choice. A second reader solves each question without the key. Disputed questions are not asked.
- **One hit is not enough.** If a single answer would skip three or more earlier lessons, a second question from their middle has to confirm it. If that one is missed, the first counts as luck.
- **A direct miss counts more** than any conclusion.
- **Nothing is lost.** A skipped lesson leaves a short entry with a summary and a question. It is recalled after about two days if it was only inferred, or about eight if it was needed for a solved question. After a miss the lesson returns.

## Simulation

| Lessons | Slip / guess | Knows   | Questions | Known | Skipped rightly | Skipped wrongly |
| ------- | ------------ | ------- | --------- | ----- | --------------- | --------------- |
| 8       | 10 % / 5 %   | nothing | 3.4       | 0.0   | 0.0             | 0.2             |
| 8       | 10 % / 5 %   | some    | 3.6       | 2.4   | 1.8             | 0.2             |
| 8       | 10 % / 5 %   | most    | 3.6       | 5.6   | 3.7             | 0.2             |
| 8       | 20 % / 15 %  | nothing | 3.4       | 0.0   | 0.0             | 0.8             |
| 8       | 20 % / 15 %  | some    | 3.4       | 2.4   | 1.7             | 0.8             |
| 8       | 20 % / 15 %  | most    | 3.5       | 5.6   | 3.4             | 0.4             |
| 15      | 10 % / 5 %   | nothing | 3.4       | 0.0   | 0.0             | 0.2             |
| 15      | 10 % / 5 %   | some    | 4.7       | 4.9   | 3.3             | 0.5             |
| 15      | 10 % / 5 %   | most    | 4.7       | 11.1  | 7.2             | 0.5             |
| 15      | 20 % / 15 %  | nothing | 3.7       | 0.0   | 0.0             | 1.2             |
| 15      | 20 % / 15 %  | some    | 4.4       | 5.1   | 3.2             | 1.5             |
| 15      | 20 % / 15 %  | most    | 4.5       | 11.0  | 6.5             | 0.7             |
| 28      | 10 % / 5 %   | nothing | 3.0       | 0.0   | 0.0             | 0.3             |
| 28      | 10 % / 5 %   | some    | 4.9       | 9.6   | 5.2             | 0.9             |
| 28      | 10 % / 5 %   | most    | 4.9       | 21.0  | 11.2            | 0.9             |
| 28      | 20 % / 15 %  | nothing | 3.3       | 0.0   | 0.0             | 1.7             |
| 28      | 20 % / 15 %  | some    | 4.5       | 9.5   | 4.7             | 2.1             |
| 28      | 20 % / 15 %  | most    | 4.6       | 21.1  | 10.3            | 1.1             |

Averages over 1,500 simulated learners per row. The numbers show how the rules behave, not how people learn. Real knowledge has more gaps, and the tutor's judgement of what a question needs can be wrong. Repeat it with `node validation/placement-simulation.mjs`.
