/**
 * Datasets and published results from Raftery, Sevcikova & Silverman (2021),
 * "The vote Package", R Journal 13/2, used as regression fixtures.
 */
import type { Ballots } from "../src/stv/types";

/** `food_election`, p. 674. NA in the paper is 0 here. */
export const foodCandidates = [
  "Oranges",
  "Pears",
  "Chocolate",
  "Strawberries",
  "Sweets",
];

export const foodBallots: Ballots = [
  [0, 0, 1, 2, 0],
  [0, 0, 1, 2, 0],
  [0, 0, 1, 2, 0],
  [2, 1, 0, 0, 0],
  [0, 0, 0, 1, 0],
  [1, 0, 0, 0, 0],
  [0, 0, 0, 0, 1],
  [1, 0, 0, 0, 0],
  [0, 0, 1, 2, 0],
  [0, 0, 1, 0, 2],
  [1, 0, 0, 0, 0],
  [0, 0, 1, 2, 0],
  [0, 0, 1, 2, 0],
  [0, 0, 1, 2, 0],
  [0, 0, 1, 0, 2],
  [1, 0, 0, 0, 0],
  [0, 0, 1, 0, 2],
  [2, 1, 0, 0, 0],
  [0, 0, 1, 0, 2],
  [0, 0, 1, 2, 0],
];

/** `faculty`, p. 689, built column-wise in the paper. */
export const facultyCandidates = [
  "Cauchy",
  "Gauss",
  "Laplace",
  "Nightingale",
  "Poisson",
];

const facultyColumns = [
  [3, 4, 4, 4, 4, 5, 4, 5, 5, 5], // Cauchy
  [4, 1, 2, 2, 2, 2, 2, 2, 2, 4], // Gauss
  [5, 2, 1, 3, 1, 3, 3, 4, 4, 1], // Laplace
  [1, 3, 5, 1, 3, 1, 5, 1, 1, 2], // Nightingale
  [2, 5, 3, 5, 5, 4, 1, 3, 3, 3], // Poisson
];

export const facultyBallots: Ballots = Array.from({ length: 10 }, (_, i) =>
  facultyColumns.map((col) => col[i])
);
