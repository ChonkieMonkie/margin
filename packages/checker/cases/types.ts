// Margin, a math notebook that checks your solutions line by line.
// Copyright (C) 2026  ChonkieMonkie
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

export interface TestCase {
  name: string;
  area: 'algebra' | 'equations' | 'derivatives' | 'integrals' | 'limits' | 'linear-algebra' | 'physics' | 'trig-log';
  /** Where the case comes from: the pre-study, handwritten work typed in LaTeX, or written for the suite. */
  source: 'pre-study' | 'handwritten' | 'suite';
  lines: string[];
  /** Exactly the lines (0-based) that must be flagged as error or warning. Every other line must be ok or undecided. */
  flag: number[];
}
